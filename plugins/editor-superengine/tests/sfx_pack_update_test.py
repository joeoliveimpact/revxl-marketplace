"""Sound pack update regressions: fetch a pack, then a newer one, in a temp workspace (no network)."""
import hashlib
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/reel-sound-pass/scripts/sfx_ingest.py"


def pack(folder, name, files):
    z = folder / name
    with zipfile.ZipFile(z, "w") as out:
        for rel, data in files.items():
            out.writestr(rel, data)
    data = z.read_bytes()
    m = folder / (name + ".json")
    m.write_text(json.dumps({"url": z.resolve().as_uri(), "sha256": hashlib.sha256(data).hexdigest(),
                             "bytes": len(data)}), encoding="utf-8")
    return m


def run(ws, *args):
    p = subprocess.run([sys.executable, "-X", "utf8", "-I", str(SCRIPT), *args], cwd=ws,
                       capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert p.returncode == 0, p.stdout + p.stderr
    return p.stdout


def main():
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        lib = td / "editor" / "sound"
        v1 = pack(td, "v1.zip", {"a.mp3": b"a1", "b.mp3": b"b1", "count-tick.mp3": b"t", "beds/x.mp3": b"x"})
        assert "ready: 3 files" in run(td, "fetch", "--manifest", str(v1))
        assert not (lib / "count-tick.mp3").exists()
        (lib / "b.mp3").write_bytes(b"client edit")
        (lib / "count-tick.mp3").write_bytes(b"t")  # an older install that still has it
        v2 = pack(td, "v2.zip", {"a.mp3": b"a2", "b.mp3": b"b2", "c.mp3": b"c", "beds/x.mp3": b"x"})
        run(td, "fetch", "--manifest", str(v2))
        names = sorted(p.relative_to(lib).as_posix() for p in lib.rglob("*") if p.is_file() and p.name != "library-index.json")
        assert names == ["a.mp3", "b-2.mp3", "b.mp3", "beds/x.mp3", "c.mp3"], names
        assert (lib / "a.mp3").read_bytes() == b"a2"            # untouched pack file: replaced, no a-2
        assert (lib / "b.mp3").read_bytes() == b"client edit"   # client's change: kept
        assert (lib / "b-2.mp3").read_bytes() == b"b2"
        assert "verified: 5 files" in run(td, "verify")
    print("sfx pack update test passed")


if __name__ == "__main__":
    main()
