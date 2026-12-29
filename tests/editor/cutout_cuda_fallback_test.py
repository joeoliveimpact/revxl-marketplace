#!/usr/bin/env python3
"""The person cutout reruns on the processor after a graphics-card failure, never leaves a half-written file under
its final name, and setup catches a broken card and survives a failed swap back (G6). No GPU, no model: stubs only.
usage: <editor python> -X utf8 -I tests/editor/cutout_cuda_fallback_test.py"""
import contextlib, io, sys, tempfile, types
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
sys.path[:0] = [str(PLUGIN / "skills" / d) for d in ("reel-canvas-build/scripts", "_shared", "editor-doctor/scripts")]
import cutout  # noqa: E402
import install  # noqa: E402

fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)


def run(td, fail_at=None, error=None, earlier=None, player=False):
    """One cutout() on stubs. fail_at: "load" or "matte" raises error on the card. -> facts."""
    src, out = td / "src.mp4", td / "matte" / "cutout.mov"
    src.write_bytes(b"full")
    if earlier:
        out.parent.mkdir(parents=True)
        out.write_bytes(earlier)
    tried, wrote = [], []

    def load(dev=None):
        dev = dev or "cuda"
        tried.append(dev)
        if dev == "cuda" and fail_at == "load":
            raise error
        return "model", dev

    def rvm(model, dev, src, dst, size, rate, tmp):
        wrote.append(Path(dst))
        if dev == "cuda" and fail_at == "matte":
            Path(dst).write_bytes(b"half")  # the encoder had closed a short but readable file
            raise error
        Path(dst).write_bytes(b"full")

    said, got = io.StringIO(), None
    with mock.patch.multiple(cutout, torch_ready=lambda: True, load_rvm=load, rvm=rvm, frame_size=lambda v: (8, 8),
                             report_check=lambda a, b, offset=0: []), \
            mock.patch.multiple(cutout.fps, probe_fps=lambda v: "30/1", is_vfr=lambda v: False,
                                frame_count=lambda v: 10 if Path(v).read_bytes() == b"full" else 4), \
            mock.patch.dict(sys.modules, torch=types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: True))), \
            contextlib.redirect_stdout(said), \
            (open(out, "rb") if player else contextlib.nullcontext()):   # Windows: no rename over an open file
        try:
            got = cutout.cutout(src, out, "rvm", td / "tmp")
        except (RuntimeError, OSError, cutout.CutoutError) as e:
            got = str(e)
    left = sorted(p.name for p in out.parent.iterdir())
    return dict(tried=tried, got=got, said=said.getvalue(), left=left, wrote=wrote, out=out)


for name, fail_at, message in (
        ("the first convolution fails", "matte", "cuDNN error: CUDNN_STATUS_EXECUTION_FAILED"),
        ("out of card memory part way", "matte", "CUDA out of memory. Tried to allocate 2.00 GiB"),
        ("the model won't load onto the card", "load", "CUDA error: unspecified launch failure")):
    with tempfile.TemporaryDirectory() as d:
        r = run(Path(d), fail_at, RuntimeError(message))
        got = r["got"]
        ck(name + ": reruns on the processor", r["tried"] == ["cuda", "cpu"] and isinstance(got, dict)
           and got["device"] == "cpu", (r["tried"], got))
        ck(name + ": says so in one line", sum("processor instead" in x for x in r["said"].splitlines()) == 1, r["said"])
        ck(name + ": the finished file is the whole processor one, nothing else left",
           r["left"] == ["cutout.mov"] and r["out"].read_bytes() == b"full", r["left"])

with tempfile.TemporaryDirectory() as d:
    r = run(Path(d), "matte", RuntimeError("size mismatch for backbone.weight"))
    ck("another error still stops the run", r["tried"] == ["cuda"] and r["got"] == "size mismatch for backbone.weight",
       (r["tried"], r["got"]))
    ck("another error leaves no file", r["left"] == [], r["left"])

with tempfile.TemporaryDirectory() as d:
    r = run(Path(d))
    ck("frames are written under a temporary name (a killed run leaves no finished-looking cutout)",
       r["wrote"] and r["out"] not in r["wrote"] and r["left"] == ["cutout.mov"], (r["wrote"], r["left"]))

for name, fail_at, message in (("the model won't load", "load", "size mismatch"), ("matting fails part way", "matte", "disk full")):
    with tempfile.TemporaryDirectory() as d:
        r = run(Path(d), fail_at, RuntimeError(message), earlier=b"full, last run")
        ck("a re-run where " + name + " keeps the finished cutout from before",
           r["left"] == ["cutout.mov"] and r["out"].read_bytes() == b"full, last run", (r["got"], r["left"]))

# a finished cutout that a player has open (F7)
with tempfile.TemporaryDirectory() as d:
    r = run(Path(d), earlier=b"full, last run", player=True)
    ck("an open cutout.mov still gets the new cutout", isinstance(r["got"], dict) and r["out"].read_bytes() == b"full"
       and r["left"] == ["cutout.mov"], (r["got"], r["left"]))
with tempfile.TemporaryDirectory() as d:
    def stuck(part, out):
        raise OSError(f"{Path(out).name} couldn't be replaced. The finished file is kept as {Path(part).name}.")
    with mock.patch.object(cutout.runtime, "promote", stuck), mock.patch.object(cutout.os, "replace", stuck):
        r = run(Path(d), earlier=b"full, last run")
    kept = [p for p in r["left"] if p.endswith(".partial.mov")]
    ck("when it can't be replaced at all, the finished cutout is kept and named", len(kept) == 1 and kept[0] in str(r["got"])
       and (r["out"].parent / kept[0]).read_bytes() == b"full", (r["got"], r["left"]))

# ---- setup: the card check runs a real convolution -------------------------------------------------------------------
torch, vision = mock.MagicMock(), mock.MagicMock()
torch.cuda.is_available.return_value = True
torch.ones.return_value.__matmul__.return_value.sum.return_value = 256.0 ** 3
vision.ops.nms.return_value.tolist.return_value = [0]
torch.nn.Conv2d.side_effect = RuntimeError("cuDNN error")
with mock.patch.dict(sys.modules, {"torch": torch, "torch.nn": torch.nn, "torchvision": vision, "torchvision.ops": vision.ops}):
    try:
        exec(install.Setup.TORCH_CUDA_CHECK, {})
        caught = False
    except RuntimeError:
        caught = True
ck("setup's card check fails when a convolution can't run", caught, "the check passed")


# ---- setup: putting the processor version back fails -----------------------------------------------------------------
def swap_back(torch_imports):
    with tempfile.TemporaryDirectory() as d:
        s = install.Setup.__new__(install.Setup)
        s.st, s.key, s.gpu_switch = Path(d), "win-x64", "off"
        s.pins = {"torch_cuda": {"min_driver": 580, "min_compute": 7.5, "min_free_gb": 6}}
        s.state = {"python_packages": {"engine": "parakeet-cpu"}}
        s.log = io.StringIO()
        s.save = lambda: None
        s.torch_variant = lambda: "cuda"
        s.torch_swap = lambda cuda: False
        bad = types.SimpleNamespace(returncode=1, stdout="", stderr="error: Failed to download torch")
        s.last_result = bad
        s.run = lambda cmd, **kw: types.SimpleNamespace(returncode=0 if torch_imports else 1, stdout="", stderr="")
        said = io.StringIO()
        with mock.patch.object(install.rt, "align_supported", lambda: True), \
                mock.patch.object(install.rt, "gpu_read", lambda: ("no", "")), \
                mock.patch.object(install.rt, "python_env", lambda st: {}), \
                mock.patch.object(install.rt, "tool", lambda name, st=None: name), contextlib.redirect_stdout(said):
            try:
                s.gpu_variant(set())
                return None, s.state["gpu"], said.getvalue()
            except install.Fail as e:
                return str(e), s.state["gpu"], said.getvalue()


failed, g, said = swap_back(torch_imports=True)
ck("swap back fails, cutout engine still works: setup carries on", failed is None and g.get("torch") == "cuda", (failed, g))
ck("... and says what to do", "run the setup again" in said.lower(), said)
failed, g, said = swap_back(torch_imports=False)
ck("swap back leaves it broken: setup stops and says to run it again",
   failed is not None and "run the setup again" in failed.lower(), failed)

print("cutout_cuda_fallback " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
