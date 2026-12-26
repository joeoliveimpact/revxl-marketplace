#!/usr/bin/env python3
"""Setup checks torch with torch's own graphics libraries, not parakeet's CUDA 12 ones (G1). Part 1 runs anywhere.
Part 2 runs setup's real card check when the installed torch is a CUDA build and the card answers, else it says SKIP.
The installed state is only read. usage: <editor python> -X utf8 -I tests/editor/setup_cuda_check_test.py"""
import io, json, os, subprocess, sys, tempfile, types
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
sys.path[:0] = [str(PLUGIN / "skills" / d) for d in ("editor-doctor/scripts", "_shared")]
import install  # noqa: E402
import runtime as rt  # noqa: E402

fails = []
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"   # nothing may be written into the installed environment
os.environ.setdefault("EDITOR_SE_UV", "uv")


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)


def setup(folder, run):
    s = install.Setup.__new__(install.Setup)
    s.st, s.key, s.log = Path(folder), "win-x64", io.StringIO()
    s.pins = json.loads((Path(install.__file__).parent / "pins.json").read_text(encoding="utf-8"))
    s.state = {"python_packages": {"engine": "parakeet-gpu"}}
    s.save = lambda: None
    s.run = run
    return s


# ---- every torch child setup starts ----------------------------------------------------------------------------------
with tempfile.TemporaryDirectory() as d:
    theirs = os.path.join(d, "venv", "Lib", "site-packages", "nvidia", "cudnn", "bin")
    os.makedirs(theirs)
    seen = []

    def record(cmd, env=None, **kw):
        if "-c" in cmd and "import torch" in str(cmd[-1]) or "onnx" in str(cmd[-1]):
            seen.append(theirs.lower() in env["PATH"].lower())
        return types.SimpleNamespace(returncode=0, stdout="", stderr="")

    s = setup(d, record)
    with mock.patch.object(install.rt, "tool", lambda name, st=None: name), \
            mock.patch.object(install.rt, "align_supported", lambda: True), mock.patch.object(sys, "platform", "win32"):
        s.torch_swap(True)
        s.torch_swap(False)
        s.python_packages("parakeet-gpu")
    ck("no torch check sees the nvidia-* wheel folders", len(seen) >= 3 and not any(seen), seen)

# ---- the real card check on this computer ----------------------------------------------------------------------------
real = rt.state_dir()
py = rt.tool("python", real) if (real / "state.json").is_file() else None
env = rt.python_env(real)
ours = {os.path.normcase(p) for p in rt._nvidia_dll_dirs(real)}
clean = dict(env, PATH=os.pathsep.join(p for p in env["PATH"].split(os.pathsep) if os.path.normcase(p) not in ours))
card = py and subprocess.run([py, "-c", "import torch, sys; sys.exit(not torch.cuda.is_available())"], env=clean,
                             capture_output=True, timeout=600).returncode == 0
if not card or sys.platform != "win32":
    print("SKIP the real card check (no CUDA torch with a working card here)")
else:
    with tempfile.TemporaryDirectory() as d:   # setup's scratch folder; python, its packages and the card are real
        said = []

        def run(cmd, env=None, **kw):
            if cmd[0] == os.environ["EDITOR_SE_UV"]:   # the install itself is not run
                return types.SimpleNamespace(returncode=0, stdout="", stderr="")
            r = subprocess.run([str(c) for c in cmd], env=env, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=600)
            said.append((r.stderr.strip().splitlines() or [""])[-1][:250])
            return r

        s = setup(d, run)
        real_env, real_dirs = rt.python_env, rt._nvidia_dll_dirs
        with mock.patch.object(install.rt, "tool", lambda name, st=None: py), \
                mock.patch.object(install.rt, "python_env", lambda st=None, base=None: real_env(real, base)), \
                mock.patch.object(install.rt, "_nvidia_dll_dirs", lambda st: real_dirs(real)):
            ok = s.torch_swap(True)
        ck("setup's real card check passes on this working card (parakeet's folders: %d)" % len(ours), ok, said)

print("setup_cuda_check " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
