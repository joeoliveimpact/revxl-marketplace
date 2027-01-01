"""Cut the speaker out of a clip: a ProRes 4444 .mov with straight alpha, frame for frame with the clip.

  <editor python> -X utf8 -I cutout.py <src.mp4> <out.mov> [--engine auto|rvm|remove-background] [--tmp DIR]
  <editor python> -X utf8 -I cutout.py --check <src.mp4> <cutout.mov>
  <editor python> -X utf8 -I cutout.py --selftest

auto = RVM (RobustVideoMatting resnet50 on torch + torchvision) when this Python can import both, otherwise
HyperFrames' remove-background (the backup method). When the graphics card can't run RVM (a CUDA, cuDNN or
out-of-memory error), the whole clip is rerun on the processor. A VFR clip is first converted to CFR at its average
rate (HF-3) into --tmp (default <out>/../../render-tmp, i.e. work/render-tmp/); everything written there is deleted
when the run ends, and the folder too when it is then empty. The output gets its name only when it is whole and has
exactly as many frames as the clip it was matted from; a run that fails leaves an earlier finished cutout as it was.
Last stdout line: one JSON summary.

  <editor python> -X utf8 -I cutout.py --spans <cut master> <start>-<end> [...]
cuts the speaker out of only those frames (end not included) for the lines that show them over pictures. Each is
kept in work/matte/spans/ under a name made of the cutout's settings (MATTE), the master's `.cut` record, size and
time, and the frames, so a new cut or a new setting never reuses an old one; a whole-reel
cutout made from this same master (work/matte/cutout.mov) is used instead.

After every cutout (and with --check) each frame is compared with the camera picture and suspect frames are listed to
look at full size: a part that may be missing (a chopped hand), a hole, or a loose bit (a smudge). It never changes
the cutout. Limits: it misses a lost part that sits where the speaker usually is, that looks like the background (a
dark hand on a dark wall), or that is small; it flags moved objects, light changes, shadows and real gaps between arm
and body. No suspects is not a clean bill: still look at the gestures.

Port notes: rewritten from our own earlier templates/matte/rvm_cutout.py (Shortform SE). Changed: size and fps
come from the clip (no 2160x3840@30 constants); the editor's own ffmpeg and env; the CFR step and both
frame-parity checks; the remove-background fallback; the hub code pinned to a commit and the weights fetched
and sha256-checked by this script; TORCH_HOME under the editor's state folder; BT.709 tags with a BT.709
conversion matrix (the old smpte170m tag is gone); RGB is the source picture inside the subject (RVM's fgr only
in the edge band, 0 outside), so the cutout stands on its own. The --probe head A/B sheets are dropped. The
matte's faint outer tail is pulled in (tighten); no other levels on it.
Kept: resnet50, recurrent state carried frame to frame, edge band 0.02 < alpha < 0.98. Changed: the first stage
reads 405 px on the short side (was 512) and the first frame gets a run-up (STAGE_PX, RUN_UP).
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "_shared"))
sys.path.insert(0, str(HERE))
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime  # noqa: E402
import gpu  # noqa: E402
import fps  # noqa: E402

HUB_REPO = "PeterL1n/RobustVideoMatting:53d74c6826735f01f4406b5ca9075eee27bec094"  # master head 2023-03-13
WEIGHTS_URL = "https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_resnet50.pth"
WEIGHTS_SHA256 = "c191a807251164c073dce5fa408e7a816070d539b882b2a3150330a9fec112ce"  # measured 11.04.26
EDGE_LO, EDGE_HI = 0.02, 0.98
# The short side RVM's first stage reads (edges are still refined at full size). Its guide gives 270 for a head and
# shoulders, 432 for a whole body, and says higher is not better: at 512 a speaker's shirt between the forearms went
# see-through; at 270 the room showed as a dark patch in a real gap beside the arm.
STAGE_PX = 405
RUN_UP = 8  # extra passes of the first frame: the model has no memory yet, and its first frames can come out thin
MATTE = f"{STAGE_PX}-{RUN_UP}"  # in every cached cutout's name, so one made with other settings is made again
TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
# BT.709 conversion matrix + frame tags (ffmpeg 8 takes primaries/transfer from the frames, not only from TAGS)
BT709_VF = "scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=bt709:color_trc=bt709"
PRORES = ["-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuva444p10le", "-vendor", "apl0", *TAGS]
CPU_FALLBACK = ("The graphics card couldn't run the cutout, so it's running on the processor instead. Same "
                "result, but much slower: a one-minute reel can take an hour or more.")


class CutoutError(Exception):
    """A plain-English reason the cutout stopped."""


def default_tmp(out):
    """--tmp default: <out>/../../render-tmp (out = work/matte/cutout.mov -> work/render-tmp)."""
    return Path(os.path.abspath(out)).parent.parent / "render-tmp"


def cfr_close_enough(src_frames, cfr_frames):
    """H-S6b-4: the CFR copy may differ from the VFR clip by max(2 frames, 1 %)."""
    return abs(cfr_frames - src_frames) <= max(2, src_frames / 100)


def check_parity(src_frames, out_frames):
    """H-S6b-4: the cutout has exactly the frames of the clip it was matted from."""
    if out_frames != src_frames:
        raise CutoutError(f"the cutout has {out_frames} frames but the clip it was made from has {src_frames}, "
                          f"so it would drift out of sync; it was deleted")


# ---- a hard red light on the speaker -------------------------------------------------------------------------------
# In the room a strong red light looks like the room; cut out over a neutral place it reads as sunburn. A reel with a
# cutout that needs easing gets it on every shot of the speaker (cutouts and plain camera shots), on top of the reel's
# own grade, at one strength (compose.reel_light), so skin doesn't jump from shot to shot.
LIGHT_OFF = "light.json"  # {"fix": "off"} in the reel folder


def tighten(alpha):
    """The matte's faint outer tail (a dark haze round the hair on a light picture) pulled in; .9 and up unchanged."""
    import numpy as np
    return np.where(alpha >= .9, alpha, .9 * np.clip((alpha - .2) / .7, 0, 1))


def _hue_sat(rgb):
    """(hue in -180..180, saturation 0..1, value 0..1) of 0-255 pixels."""
    import numpy as np
    c = np.asarray(rgb, dtype=float) / 255
    top, low = c.max(-1), c.min(-1)
    d = top - low
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    safe = np.where(d > 0, d, 1)
    hue = np.where(top == r, 60 * (g - b) / safe, np.where(top == g, 60 * (b - r) / safe + 120,
                                                           60 * (r - g) / safe + 240))
    hue = np.where(d > 0, np.where(hue > 180, hue - 360, hue), 0)
    return hue, np.where(top > 0, d / np.where(top > 0, top, 1), 0), top


def skin_strength(rgb):
    """0..1: how strong a red cast the skin in these face pixels has. Skin of any depth under ordinary light reads
    hue 15 degrees or more; under a strong red light it reads under 10 and very saturated."""
    import numpy as np
    hue, sat, top = _hue_sat(rgb)
    skin = (hue > -25) & (hue < 50) & (sat > .15) & (top > .2)
    if skin.sum() < 200:
        return 0.0
    red = np.clip((15 - np.median(hue[skin])) / 6, 0, 1)
    strong = np.clip((np.median(sat[skin]) - .45) / .12, 0, 1)
    return round(float(red * strong) * 20) / 20


def relight(rgb, strength):
    """The approved correction on 0-255 pixels, skin colours only (a blue shirt, grey and the set stay as they are)."""
    import numpy as np
    rgb = np.asarray(rgb, dtype=float)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    k = np.clip((r - np.maximum(g, b)) / 70, 0, 1)
    out = np.stack([r * (1 - .05 * k), g + k * (r - g) * .17, b + k * (r - b) * .05], -1)
    hue = _hue_sat(rgb)[0]
    w = strength * np.clip((hue + 25) / 15, 0, 1) * np.clip((55 - hue) / 20, 0, 1)
    return np.clip(rgb + w[..., None] * (out - rgb), 0, 255)


def light_on(reel):
    try:
        return json.loads((Path(reel) / LIGHT_OFF).read_text(encoding="utf-8")).get("fix") != "off"
    except (OSError, ValueError, AttributeError):
        return True


def line_light(master, start, end, face):
    """This line's strength; a measure that can't be made is said, and the colour is left as filmed."""
    try:
        return _line_light(master, start, end, face)
    except (OSError, ValueError, subprocess.SubprocessError, CutoutError, fps.FpsError):
        print("note: couldn't check the light on your face for one part, so its colour is left as filmed.", flush=True)
        return 0.0


def _line_light(master, start, end, face):
    """This line's strength, from five frames of the cut; face = (centre x, head top, head height, body end) as
    frame fractions. The stills and the video both ask here, so they match."""
    import numpy as np
    w, h = frame_size(master)
    fx, top, tall = face[:3]
    half = .2 * tall * h
    x, y = max(0, int(fx * w - half)), max(0, int((top + .3 * tall) * h))
    cw, ch = max(2, min(w - x, int(2 * half))), max(2, min(h - y, int(.45 * tall * h)))
    rate = Fraction(fps.parse_fps(str(fps.probe_fps(master))))
    step = max(1, (end - start) // 5)
    got = subprocess.run([runtime.tool("ffmpeg"), "-v", "error", "-nostdin", "-ss", f"{float(max(0, start - .5) / rate):.4f}",
                          "-i", str(master), "-an", "-vf", f"select=not(mod(n\\,{step})),crop={cw}:{ch}:{x}:{y}",
                          "-fps_mode", "passthrough", "-frames:v", "5", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, timeout=600, env=runtime.python_env())
    if got.returncode:  # not the same as normal light; the video is still made, with its colour as filmed
        print("note: couldn't check the light on your face for one part, so its colour is left as filmed.", flush=True)
        return 0.0
    return skin_strength(np.frombuffer(got.stdout, np.uint8).reshape(-1, 3)) if got.stdout else 0.0


def light_filter(strength, folder):
    """The ffmpeg filter for that correction (rgb with alpha in, the same out), its .cube written into folder."""
    import numpy as np
    cube = Path(folder) / f"light-{round(strength * 100)}.cube"
    if not cube.is_file():
        i = np.arange(33 ** 3)
        grid = np.stack([i % 33, i // 33 % 33, i // 33 ** 2], -1) * (255 / 32)
        rows = relight(grid, strength) / 255
        cube.parent.mkdir(parents=True, exist_ok=True)
        part = cube.with_name(f"{cube.stem}.{os.getpid()}.part")  # a half written table would fail every time after
        part.write_text("LUT_3D_SIZE 33\n" + "".join(f"{r:.6f} {g:.6f} {b:.6f}\n" for r, g, b in rows), "utf-8")
        os.replace(part, cube)
    # ffmpeg unescapes a filter argument twice (the graph, then the option); quotes can't hold an apostrophe
    path = str(cube.resolve()).replace("\\", "/")
    path = re.sub(r"([\\':])", r"\\\1", path)
    path = re.sub(r"([\\'\[\],;])", r"\\\1", path)
    return f"format=gbrap12le,lut3d=file={path}"


def _says_light(make):
    """A correction that fails says so plainly, and how to go on."""
    def run(*args):
        try:
            return make(*args)
        except (OSError, subprocess.SubprocessError, CutoutError, fps.FpsError) as error:
            raise CutoutError("The coloured light on your face couldn't be eased, so no video was made. Run it again; "
                              f"if it fails again, ask Claude to leave your colour as filmed. ({error})") from None
    return run


@_says_light
def relit(master, mov, first, start, end, strength):
    """This line's cutout (frames first.. of mov) with the correction, kept beside the cut stretches."""
    out = reel_of(master) / SPANS / f"{span_key(master, start, end)}-light{round(strength * 100)}.mov"
    if not out.is_file():
        out.parent.mkdir(parents=True, exist_ok=True)
        part = out.with_suffix(".part.mov")
        rate = fps.probe_fps(master)
        try:
            ffmpeg(["-i", str(mov), "-vf", f"trim=start_frame={first}:end_frame={first + end - start},"
                    f"setpts=N/(({rate})*TB),scale=in_color_matrix=bt709:in_range=tv,"
                    f"{light_filter(strength, out.parent)},{BT709_VF},format=yuva444p10le",
                    "-r", rate, *PRORES, str(part)], "correct the light on your cutout", out.with_suffix(".log"))
            check_parity(end - start, fps.frame_count(part))
            os.replace(part, out)
        finally:
            part.unlink(missing_ok=True)
            out.with_suffix(".log").unlink(missing_ok=True)
    return out


@_says_light
def relit_camera(master, strength):
    """The camera picture with the cutouts' correction, kept beside the cut stretches; no strength = the cut itself."""
    if not strength:
        return Path(master)
    out = reel_of(master) / SPANS / f"{master_id(master)}-camera-light{round(strength * 100)}.mp4"
    if not out.is_file():
        out.parent.mkdir(parents=True, exist_ok=True)
        part = out.with_suffix(".part.mp4")
        print("Easing the coloured light on your camera shots (once per cut)...", flush=True)
        try:
            ffmpeg(["-i", str(master), "-map", "0:v:0", "-an", "-vf",
                    f"scale=in_color_matrix=bt709:in_range=tv,{light_filter(strength, out.parent)},{BT709_VF},format=yuv420p",
                    *gpu.h264(12, "fast"), *TAGS, str(part)], "correct the light on your camera shots",
                   out.with_suffix(".log"))
            check_parity(fps.frame_count(master), fps.frame_count(part))
            os.replace(part, out)
        finally:
            part.unlink(missing_ok=True)
            out.with_suffix(".log").unlink(missing_ok=True)
    return out


def ffmpeg(args, what, log):
    with open(log, "w", encoding="utf-8") as err:
        rc = subprocess.run([runtime.tool("ffmpeg"), "-v", "error", "-y", *args], stderr=err,
                            env=runtime.python_env()).returncode
    if rc:
        raise CutoutError(f"ffmpeg couldn't {what}: {last_line(log)}")


def last_line(log):
    try:
        lines = Path(log).read_text(encoding="utf-8", errors="replace").strip().splitlines()
    except OSError:
        lines = []
    return lines[-1][:300] if lines else "no details"


def frame_size(video):
    """(width, height) of the decoded picture (a 90/270 rotation tag swaps them; ffmpeg auto-rotates)."""
    s = fps._stream(video, None, ["-show_entries", "stream=width,height:stream_side_data=rotation"], "picture size")
    try:
        w, h = int(s["width"]), int(s["height"])
    except (KeyError, TypeError, ValueError):
        raise CutoutError(f"couldn't read the picture size of {Path(video).name}") from None
    rot = next((d.get("rotation") for d in s.get("side_data_list") or [] if "rotation" in d), 0)
    return (h, w) if abs(int(rot or 0)) % 180 == 90 else (w, h)


def to_cfr(src, rate, dst, log):
    ffmpeg(["-i", str(src), "-map", "0:v:0", "-an", "-sn", "-dn", "-vf", f"fps={rate},{BT709_VF}", "-fps_mode", "cfr",
            *gpu.h264(8, "fast"), "-pix_fmt", "yuv420p", *TAGS, str(dst)],
           "convert the clip to a constant frame rate", log)


def torch_ready():
    if runtime.masked("torch"):  # test-only mask (runtime.py docstring)
        return False
    runtime.torch_dlls_first()
    try:
        import torch, torchvision  # noqa: F401
        return True
    except Exception:  # ImportError, or a DLL that won't load
        return False


def fetch_weights(path):
    """rvm_resnet50.pth into torch.hub's checkpoints folder, sha256-checked (torch.hub then skips its download)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.is_file():
        part = path.with_name(path.name + ".part")
        try:
            with urllib.request.urlopen(WEIGHTS_URL, timeout=60) as r, open(part, "wb") as f:
                shutil.copyfileobj(r, f, 1 << 20)
        except OSError as e:
            part.unlink(missing_ok=True)
            raise CutoutError(f"couldn't download the RVM model ({e}); check the internet connection and run it again") from None
        os.replace(part, path)
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    if h.hexdigest() != WEIGHTS_SHA256:
        path.unlink(missing_ok=True)
        raise CutoutError("the downloaded RVM model doesn't match its checksum, so it was deleted; run it again "
                          "(it downloads afresh), and if this repeats, send the setup report")


_MODELS = {}  # one load per process: --spans cuts several stretches


def load_rvm(dev):
    """(model, device): the pinned hub code with the checked weights, under TORCH_HOME."""
    hub = Path(os.environ["TORCH_HOME"]) / "hub"
    if dev in _MODELS:
        return _MODELS[dev], dev
    fetch_weights(hub / "checkpoints" / "rvm_resnet50.pth")
    import torch
    torch.hub.set_dir(str(hub))
    model = torch.hub.load(HUB_REPO, "resnet50", pretrained=True, trust_repo=True, skip_validation=True)
    _MODELS[dev] = model.to(dev).eval()
    return _MODELS[dev], dev


def rvm(model, dev, src, out, size, rate, tmp):
    """Mattes src frame by frame into out (a decode that stops early is caught by check_parity)."""
    import numpy as np
    import torch
    w, h = size
    ds, n_bytes = min(1, STAGE_PX / min(w, h)), w * h * 3
    env = runtime.python_env()
    dlog, elog = open(tmp / "decode.log", "w", encoding="utf-8"), open(tmp / "encode.log", "w", encoding="utf-8")
    dec = subprocess.Popen([runtime.tool("ffmpeg"), "-v", "error", "-i", str(src), "-map", "0:v:0", "-f", "rawvideo",
                            "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, stderr=dlog, env=env)
    enc = subprocess.Popen([runtime.tool("ffmpeg"), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba",
                            "-s", f"{w}x{h}", "-r", rate, "-i", "-",
                            "-vf", BT709_VF, *PRORES, str(out)],
                           stdin=subprocess.PIPE, stderr=elog, env=env)
    rec = [None] * 4
    try:
        with torch.no_grad():
            while True:
                buf = dec.stdout.read(n_bytes)
                if len(buf) < n_bytes:
                    break
                pic = np.frombuffer(buf, np.uint8).reshape(h, w, 3)
                x = torch.from_numpy(pic.copy()).to(dev).permute(2, 0, 1).float().div(255)[None]
                for _ in range(1 + (RUN_UP if rec[0] is None else 0)):  # only the last pass is kept
                    fgr, pha, *rec = model(x, *rec, downsample_ratio=ds)
                a = tighten(pha[0, 0].clamp(0, 1).cpu().numpy()).astype(np.float32)
                rgb = np.zeros((h, w, 3), np.uint8)
                inside, band = a >= EDGE_HI, (a > EDGE_LO) & (a < EDGE_HI)
                rgb[inside] = pic[inside]
                rgb[band] = (fgr[0].permute(1, 2, 0).clamp(0, 1).cpu().numpy()[band] * 255).round().astype(np.uint8)
                enc.stdin.write(np.dstack([rgb, (a * 255).round().astype(np.uint8)]).tobytes())
    except BrokenPipeError:
        pass  # the encoder stopped; its log says why (below)
    finally:
        dec.kill()
        dec.wait()
        try:
            enc.stdin.close()
        except OSError:
            pass
        rc = enc.wait()
        dlog.close()
        elog.close()
    if rc:
        raise CutoutError(f"ffmpeg couldn't write the cutout: {last_line(tmp / 'encode.log')}")


def cuda_failure(e):
    """True for a graphics-card failure (CUDA, cuDNN, out of memory); any other error must still stop the run."""
    return re.search(r"cuda|cudnn|cublas|out of memory", str(e), re.I) is not None


def matte_rvm(src, out, size, rate, tmp):
    """RVM on the graphics card when there is one; a card failure reruns the whole clip on the processor.
    -> (device, wall start, CPU start): the clocks start after the download and model load."""
    import torch
    for dev in (["cuda"] if torch.cuda.is_available() else []) + ["cpu"]:
        try:
            model, dev = load_rvm(dev)
            wall, cpu = time.perf_counter(), time.process_time()
            rvm(model, dev, src, out, size, rate, tmp)
            return dev, wall, cpu
        except RuntimeError as e:  # includes torch.cuda.OutOfMemoryError
            if dev != "cuda" or not cuda_failure(e):
                raise
            print(CPU_FALLBACK, flush=True)


def remove_background(src, out, rate, tmp):
    """HyperFrames' ProRes 4444 .mov, then re-timed to the clip's exact rate (0.8.184 writes it rounded to
    2 decimals, e.g. 2843/100 for 3440/121) by a stream copy: no re-encode."""
    log, raw = tmp / "remove-background.log", tmp / "remove-background.mov"
    with open(log, "w", encoding="utf-8") as err:
        rc = subprocess.run(runtime.hyperframes_cmd("remove-background", str(src), "-o", str(raw)), cwd=tmp,
                            stdout=err, stderr=subprocess.STDOUT, env=runtime.hyperframes_env()).returncode
    if rc:
        raise CutoutError(f"the backup cutout (remove-background) failed: {last_line(log)}")
    ffmpeg(["-r", rate, "-i", str(raw), "-map", "0:v:0", "-c", "copy", str(out)], "re-time the backup cutout",
           tmp / "retime.log")
    return "auto"


# ---- suspect frames --------------------------------------------------------------------------------------------------
# The idea of our fired-my-staff reel's missing-hand script, with no hand-picked zones or empty-room still: the
# background plate is learnt from the frames themselves, wherever the cutout says "background".
CHECK_W = 270        # every size below is in pixels at this width
DIFF, CLEAR, SOLID = 30, 90, 128
USUAL = 0.3          # a spot the speaker covers in under 30% of frames is "not usually the speaker"
MIN_MISSING, MIN_HOLE, MIN_LOOSE = 30, 40, 40   # ponytail: tuned on two real reels; raise if the list is noise


def background(frames):
    """(plate, known, usual) from sampled (rgb, alpha) pairs: the median background colour, where it was ever seen,
    and where the speaker usually is."""
    import numpy as np
    rgb = np.ma.array(np.stack([f for f, _ in frames]),
                      mask=np.repeat(np.stack([a for _, a in frames])[..., None] >= CLEAR, 3, axis=3))
    plate = np.ma.median(rgb, axis=0)
    known = ~np.ma.getmaskarray(plate)[..., 0]
    usual = np.mean([a > SOLID for _, a in frames], axis=0) >= USUAL
    return np.ma.filled(plate, 0).astype(np.int16), known, usual


def blobs(mask):
    """Connected areas of a boolean picture as (size, touches the picture's edge, [(row, from, to)] runs). Joins row
    runs instead of pixels: the background alone is most of the picture, too slow one pixel at a time."""
    import numpy as np
    h, w = mask.shape
    pad = np.zeros((h, w + 2), np.int8)
    pad[:, 1:-1] = mask
    ys, xs = np.nonzero(np.diff(pad, axis=1))
    runs = [(y, a, b) for y, a, b in zip(ys[::2].tolist(), xs[::2].tolist(), xs[1::2].tolist())]
    up = list(range(len(runs)))

    def root(i):
        while up[i] != i:
            up[i] = up[up[i]]
            i = up[i]
        return i

    above, here, row = [], [], -1
    for i, (y, a, b) in enumerate(runs):
        if y != row:
            above, here, row = (here if y == row + 1 else []), [], y
        here.append(i)
        for k in above:
            if runs[k][1] < b and a < runs[k][2]:
                up[root(k)] = root(i)
    found = {}
    for i, run in enumerate(runs):
        found.setdefault(root(i), []).append(run)
    for got in found.values():
        yield (sum(b - a for _, a, b in got), any(a == 0 or b == w or y in (0, h - 1) for y, a, b in got), got)


def opened(mask):
    """3x3 erode then dilate: drops the one-pixel rim where picture and cutout edge never quite agree."""
    import numpy as np

    def grow(m, keep):
        for axis in (0, 1):
            p = np.pad(m, 1)
            a, b, c = (np.roll(p, s, axis)[1:-1, 1:-1] for s in (-1, 0, 1))
            m = keep(keep(a, b), c)
        return m

    return grow(grow(mask, np.logical_and), np.logical_or)


def suspects(rgb, alpha, plate, known, usual):
    """The reasons one frame needs a look."""
    import numpy as np
    out = []
    changed = np.abs(rgb.astype(np.int16) - plate).max(axis=2) > DIFF
    clear = alpha < CLEAR
    if any(n > MIN_MISSING for n, _, _ in blobs(opened(changed & known & ~usual & clear))):
        out.append("possible missing part")
    # a hole is see-through and walled in by the cutout, with something other than the background behind it
    odd = changed | ~known
    if any(n > MIN_HOLE and not edge and sum(int(odd[y, a:b].sum()) for y, a, b in runs) > n / 2
           for n, edge, runs in blobs(clear)):
        out.append("possible hole")
    solid = sorted((n for n, _, _ in blobs(alpha > SOLID)), reverse=True)
    if any(n > MIN_LOOSE for n in solid[1:]):
        out.append("loose bit or smudge")
    return out


def ranges(found):
    """[(frame, [reasons])] -> [[first, last, reason]], joining frames up to 2 apart."""
    out, last = [], {}
    for n, reasons in found:
        for r in reasons:
            if r in last and n - last[r][1] <= 3:
                last[r][1] = n
            else:
                last[r] = [n, n, r]
                out.append(last[r])
    return out


def check_cutout(src, mov):
    """Reads the camera clip and the cutout side by side; returns ranges() of the suspect frames."""
    w, h = frame_size(src)
    size = (CHECK_W, max(2, round(h * CHECK_W / w)))
    n_px = size[0] * size[1]

    def pairs(step):
        dec = ["-c:v", "libvpx-vp9"] if Path(mov).suffix.lower() == ".webm" else []  # ffmpeg's own VP9 drops alpha
        procs = [subprocess.Popen([runtime.tool("ffmpeg"), "-v", "error", *pre, "-i", str(path), "-map", "0:v:0",
                                   "-vf", f"{vf}scale={size[0]}:{size[1]}:flags=area", "-fps_mode", "passthrough",
                                   "-f", "rawvideo", "-pix_fmt", pix, "-"],
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=runtime.python_env())
                 for pre, path, vf, pix in (([], src, "", "rgb24"), (dec, mov, "alphaextract,", "gray"))]
        try:
            import numpy as np
            n = 0
            while True:
                a, b = procs[0].stdout.read(n_px * 3), procs[1].stdout.read(n_px)
                if len(a) < n_px * 3 or len(b) < n_px:
                    break
                if n % step == 0:
                    yield n, np.frombuffer(a, np.uint8).reshape(size[1], size[0], 3), \
                        np.frombuffer(b, np.uint8).reshape(size[1], size[0])
                n += 1
        finally:
            for p in procs:
                p.kill()
                p.wait()
                p.stdout.close()

    total = fps.frame_count(mov)
    step = max(1, total // 60)
    sample = [(a.copy(), b.copy()) for _, a, b in pairs(step)]
    if not sample:
        raise CutoutError("the clip and the cutout couldn't be read side by side")
    plate = background(sample)
    found = [(n, suspects(a, b, *plate)) for n, a, b in pairs(1)]
    # a read that stops early, or a cutout shorter than its clip, leaves frames nobody looked at
    clip = fps.frame_count(src)
    if len(found) < total or not cfr_close_enough(clip, len(found)):
        raise CutoutError(f"only {len(found)} of {max(total, clip)} frames could be compared")
    return ranges(found)


def report_check(src, mov, offset=0):
    """check_cutout() in plain words; a failed check never fails the cutout. offset = the clip's first frame in the
    reel, so a cut stretch names reel frames."""
    try:
        found = check_cutout(src, mov)
    except Exception as e:  # advice only: the cutout itself is already made and frame-checked
        print(f"The cutout couldn't be checked for lost parts ({type(e).__name__}: {e}); look through it by eye.")
        return None
    if found:
        print("Look at these frames at full size, camera against cutout (frames from 0):")
        for a, b, why in found:
            print(f"  {a + offset}-{b + offset}: {why}")
    else:
        print("The cutout check flagged nothing. It can miss things, so still look at the hand gestures.")
    return found


def cutout(src, out, engine, tmp_root, offset=0):
    src, out = Path(src), Path(out)
    if not src.is_file():
        raise CutoutError(f"{src} doesn't exist")
    if out.suffix.lower() != ".mov":
        raise CutoutError(f"the cutout must be a .mov file (ProRes 4444 with alpha), not {out.name}")
    has_torch = torch_ready()
    if engine == "rvm" and not has_torch:
        raise CutoutError("the RVM cutout needs torch and torchvision in the editor's Python, and they aren't "
                          "there; Claude re-runs the editor setup, or use --engine auto for the backup method")
    engine = ("rvm" if has_torch else "remove-background") if engine == "auto" else engine
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp_root.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="cutout-", dir=tmp_root))
    try:
        rate = fps.probe_fps(src)
        src_frames = fps.frame_count(src)
        matted, cfr = src, fps.is_vfr(src)
        if cfr:
            matted = tmp / "cfr.mp4"
            to_cfr(src, rate, matted, tmp / "cfr.log")
            got = fps.frame_count(matted)
            if not cfr_close_enough(src_frames, got):
                raise CutoutError(f"the constant-frame-rate copy has {got} frames but the clip has {src_frames} "
                                  f"(more than 2 frames or 1 % apart), so the cutout would drift; nothing was made")
        n = fps.frame_count(matted)
        # written under another name: a run that dies part way leaves no short file that looks finished, and the
        # finished cutout from an earlier run stays until this one is whole. The name is this run's own: an older
        # one may be a finished cutout a locked file kept out
        part = out.with_name(f"{out.stem}.{os.getpid()}.partial.mov")
        try:
            if engine == "rvm":
                dev, wall, cpu = matte_rvm(matted, part, frame_size(matted), rate, tmp)
            else:
                wall, cpu = time.perf_counter(), time.process_time()
                dev = remove_background(matted, part, rate, tmp)
            secs, cpu = time.perf_counter() - wall, time.process_time() - cpu
            check_parity(n, fps.frame_count(part))
        except BaseException:
            part.unlink(missing_ok=True)
            raise
        try:   # a player holding cutout.mov open must not cost the finished cutout
            runtime.promote(part, out)
        except OSError as e:
            raise CutoutError(str(e)) from None
        for old in out.parent.glob(f"{out.stem}.*.partial.mov"):
            old.unlink(missing_ok=True)
        found = report_check(matted, out, offset)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        try:
            tmp_root.rmdir()  # only when nothing else is left in it
        except OSError:
            pass
    cpu_note = f", CPU process time {cpu:.1f} s" if engine == "rvm" else ""
    print(f"info: {engine} on {dev}: {n} frames in {secs:.1f} s ({n / secs if secs else 0:.2f} fps){cpu_note}")
    return {"engine": engine, "device": dev, "src_frames": src_frames, "frames": n, "cfr_converted": cfr,
            "seconds": round(secs, 2), "out": str(out), "suspects": found}


# ---- only the stretches that show the speaker over pictures -----------------------------------------------------------
SPANS = "work/matte/spans"
WHOLE = "work/matte/cutout.mov"
GPU_FPS, CPU_FPS = 8, .4  # rough frames a second, for the estimate only


def master_id(master):
    """Which cut this master is: its `.cut` record (when it has one), size and time."""
    master = Path(master)
    record = master.with_suffix(".cut")
    st = master.stat()
    text = record.read_text(encoding="utf-8").strip() if record.is_file() else ""
    return hashlib.sha256(f"{MATTE}|{text}|{st.st_size}|{st.st_mtime_ns}".encode("utf-8")).hexdigest()[:12]


def span_key(master, start, end):
    return f"{master_id(master)}-{start}-{end}"


def reel_of(master):
    return Path(master).resolve().parents[2]  # <reel>/work/renders/master-<tag>.mp4


def whole_record(mov):
    return Path(mov).with_suffix(".master")


def span_files(master, start, end):
    """(cutout .mov, the camera clip it was made from, that clip's first frame for this stretch) once ready, else None."""
    reel, ident = reel_of(master), master_id(master)
    whole = reel / WHOLE
    record = whole_record(whole)
    if whole.is_file() and record.is_file() and record.read_text(encoding="utf-8").strip() == ident:
        return whole, Path(master), start
    base = reel / SPANS / span_key(master, start, end)
    mov, src = base.with_suffix(".mov"), base.with_suffix(".mp4")
    return (mov, src, 0) if mov.is_file() and src.is_file() else None


def estimate(frames):
    try:  # what setup recorded: loading torch for a guess costs seconds and memory on a small computer
        fast = (runtime.load_state().get("gpu", {}).get("torch") == "cuda"
                and not runtime.masked("gpu") and not runtime.masked("torch"))
    except (OSError, ValueError, AttributeError):
        fast = False
    secs = frames / (GPU_FPS if fast else CPU_FPS)
    return f"about {max(1, round(secs / 60))} minutes" if secs >= 90 else f"about {max(10, round(secs, -1)):.0f} seconds"


def cut_spans(master, spans, engine="auto"):
    """Make every missing stretch [(start, end)] (frames of the cut, end not included)."""
    master = Path(master)
    reel, ident = reel_of(master), master_id(master)
    todo = [(a, b) for a, b in sorted(set(spans)) if span_files(master, a, b) is None]
    if not todo:
        return
    folder = reel / SPANS
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.iterdir():  # stretches of an earlier cut are never used again
        if old.is_file() and not old.name.startswith((ident + "-", "light-")):  # the colour tables aren't a cut's
            old.unlink(missing_ok=True)
    frames = sum(b - a for a, b in todo)
    print(f"Cutting you out of the background for {len(todo)} part{'s' if len(todo) != 1 else ''} of the reel "
          f"({frames} frames): {estimate(frames)}.", flush=True)
    rate = fps.probe_fps(master)
    tmp = reel / "work" / "render-tmp"
    for a, b in todo:
        base = folder / span_key(master, a, b)
        src, part = base.with_suffix(".mp4"), base.with_suffix(".part.mp4")
        folder.mkdir(parents=True, exist_ok=True)
        try:
            ffmpeg(["-i", str(master), "-map", "0:v:0", "-an", "-sn", "-dn",
                    "-vf", f"trim=start_frame={a}:end_frame={b},setpts=N/(({rate})*TB),{BT709_VF}", "-r", rate,
                    *gpu.h264(8, "fast"), "-pix_fmt", "yuv420p", *TAGS, str(part)],
                   "take that part of your video", base.with_suffix(".log"))
            if fps.frame_count(part) != b - a:
                raise CutoutError(f"frames {a}-{b} of the cut came out the wrong length")
            os.replace(part, src)
        finally:
            part.unlink(missing_ok=True)
            base.with_suffix(".log").unlink(missing_ok=True)
        cutout(src, base.with_suffix(".mov"), engine, tmp, offset=a)


def selftest_check():
    """The suspect-frame rules on a drawn 60x60 scene (needs numpy)."""
    import numpy as np
    room, body = np.zeros((60, 60, 3), np.uint8), np.zeros((60, 60), np.uint8)
    body[20:60, 10:30] = 255

    def shot(alpha, extra=()):
        rgb = room.copy()
        rgb[body > 0] = 200
        for y, x, hh, ww in extra:
            rgb[y:y + hh, x:x + ww] = 150
        return rgb, alpha

    plate = background([shot(body.copy()) for _ in range(5)])
    holed, loose = body.copy(), body.copy()
    holed[35:45, 15:25] = 0
    loose[5:15, 45:55] = 255
    got = [suspects(*shot(body), *plate), suspects(*shot(body, [(5, 40, 12, 12)]), *plate),
           suspects(*shot(holed), *plate), suspects(*shot(loose, [(5, 45, 10, 10)]), *plate)]
    want = [[], ["possible missing part"], ["possible hole"], ["loose bit or smudge"]]
    fails = [] if got == want else [f"suspects: got {got}, want {want}"]
    if ranges([(1, ["a"]), (2, ["a", "b"]), (4, ["a"]), (20, ["a"])]) != [[1, 4, "a"], [2, 2, "b"], [20, 20, "a"]]:
        fails.append("ranges() joins frames wrongly")
    return fails


def selftest():
    fails = []
    try:
        fails += selftest_check()
    except ImportError:
        print("selftest: numpy isn't in this Python, so the suspect-frame rules were skipped")
    check_parity(120, 120)
    for a, b in ((120, 121), (121, 120), (0, 1)):
        try:
            check_parity(a, b)
            fails.append(f"check_parity({a}, {b}) did not raise")
        except CutoutError:
            pass
    for src, cfr, want in ((89, 91, True), (89, 92, False), (1000, 1010, True), (1000, 1011, False), (5, 3, True)):
        if cfr_close_enough(src, cfr) != want:
            fails.append(f"cfr_close_enough({src}, {cfr}) != {want}")
    out = Path("videos") / "r1" / "work" / "matte" / "cutout.mov"
    if default_tmp(out) != Path(os.path.abspath("videos/r1/work/render-tmp")):
        fails.append(f"default_tmp({out}) = {default_tmp(out)}")
    if fails:
        for f in fails:
            print(f"selftest FAILED: {f}")
        return 1
    print("selftest ok")
    return 0


def main(argv=None):
    ensure_utf8_output()
    os.environ["TORCH_HOME"] = str(runtime.state_dir() / "torch-hub")  # before torch is imported; never ~/.cache
    ap = argparse.ArgumentParser(description="Cut the speaker out of a clip (ProRes 4444 with alpha).")
    ap.add_argument("src", nargs="?")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--engine", choices=("auto", "rvm", "remove-background"), default="auto")
    ap.add_argument("--tmp", help="scratch folder (default <out>/../../render-tmp); cleaned up afterwards")
    ap.add_argument("--check", action="store_true", help="only list suspect frames of an existing cutout (out)")
    ap.add_argument("--spans", nargs="+", metavar="START-END",
                    help="with src = the cut master: cut out only these frames, cached in work/matte/spans")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks (no torch, no ffmpeg) and exit")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if a.spans:
        try:
            spans = [tuple(map(int, v.split("-"))) for v in a.spans]
            cut_spans(a.src, spans, a.engine)
        except (CutoutError, fps.FpsError, KeyError, OSError, ValueError) as e:
            print(f"cutout failed: {str(e).strip(chr(39))}")
            return 1
        return 0
    if not (a.src and a.out):
        ap.print_help()
        return 2
    if a.check:
        return 1 if report_check(a.src, a.out) is None else 0
    try:
        summary = cutout(a.src, a.out, a.engine, Path(a.tmp) if a.tmp else default_tmp(a.out))
        master = Path(a.src).resolve()
        if master.name.startswith("master-") and master.parent.name == "renders":  # reusable for stretches
            whole_record(a.out).write_text(master_id(master), encoding="utf-8")
    except (CutoutError, fps.FpsError, KeyError) as e:
        print(f"cutout failed: {str(e).strip(chr(39))}")
        return 1
    except Exception as e:  # torch / hub / OS trouble: one plain line, no traceback
        print(f"cutout failed: {type(e).__name__}: {e}")
        return 1
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main())
