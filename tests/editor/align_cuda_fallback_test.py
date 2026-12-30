#!/usr/bin/env python3
"""align_words falls back to the processor on a CUDA/cuDNN failure, and only on that (EDITSPR-209). No GPU, no model:
torch is stubbed. usage: <editor python> -X utf8 -I tests/editor/align_cuda_fallback_test.py"""
import contextlib, io, os, sys, types
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
sys.path.insert(0, str(PLUGIN / "skills" / "reel-first-cuts" / "scripts"))
sys.path.insert(0, str(PLUGIN / "skills" / "_shared"))
import align_words as aw  # noqa: E402
import runtime as rt  # noqa: E402

sys.modules["torch"] = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: True))


def run(error):
    tried = []

    def fake(dev, audio, chunk_s):
        tried.append(dev)
        if dev == "cuda":
            raise error
        return "logp", {}, dev

    aw.emissions_on = fake
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            got = aw.emissions([], 400.0)[2]
    except RuntimeError as e:
        got = "raised: %s" % e
    return tried, got, out.getvalue()


for msg in ("cudnnFinalize failed cudnn_status: CUDNN_STATUS_SUBLIBRARY_VERSION_MISMATCH", "CUDA out of memory."):
    tried, got, said = run(RuntimeError(msg))
    assert (tried, got, said.strip()) == (["cuda", "cpu"], "cpu", aw.CPU_FALLBACK), (tried, got, said)
tried, got, said = run(RuntimeError("size mismatch for lm_head.weight"))
assert tried == ["cuda"] and got.startswith("raised: size mismatch") and not said, (tried, got, said)

# the nvidia-* wheel folders leave PATH before torch loads; everything else stays
if sys.platform == "win32":
    rt._nvidia_dll_dirs = lambda st: [r"C:\st\venv\Lib\site-packages\nvidia\cudnn\bin"]
    os.environ["PATH"] = r"C:\st\venv\Lib\site-packages\nvidia\cudnn\bin;C:\Windows"
    rt.torch_dlls_first()
    assert os.environ["PATH"] == r"C:\Windows", os.environ["PATH"]
print("align_cuda_fallback ok")
