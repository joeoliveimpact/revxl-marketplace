"""The sound library (H-B7): fetch the pack, verify it, add one sound.

  sfx_ingest.py fetch [--manifest <json>]
      The pack manifest {url, sha256, bytes} comes from --manifest, else editor.config.json "sfx_pack", else the
      shipped pack.json. url null: there is no library yet, the mix ships voice only (exit 0). The download goes
      to a temp file; its size and sha256 are checked BEFORE anything is unpacked (mismatch: exit 1, the temp
      file is deleted, nothing unpacked). Then it unpacks into <paths.editor>/sound/ (no entry may land outside
      it) and records every file's sha256 in library-index.json. On a pack update, a file still exactly as the
      last pack left it is replaced; a file the client changed or added is kept and the new one is saved beside it.
      Sounds retired from the pack (RETIRED) are deleted from the library and the index by fetch and verify,
      so a fresh unpack and an existing install both stop offering them.
  sfx_ingest.py verify
      every file in the library matches its recorded sha256 (exit 1 on any difference).
  sfx_ingest.py add <file>
      adds one sound: leading and trailing near-silence trimmed (50 dB under the sound's own peak, 10 ms kept
      each side), saved as WAV, measured and recorded in the index.
Runs from the client's workspace folder. The doctor's setup runs fetch; the sound pass only runs verify.
"""
import argparse, hashlib, json, os, sys, tempfile, urllib.request, zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from _media import SR, decode, write_wav, workspace, write_json, rt  # noqa: E402
import cost_ask, measure_sfx  # noqa: E402
from safe_fetch import download, write_new  # noqa: E402

INDEX = "library-index.json"
TRIM_DB, KEEP_S = -50.0, 0.01
NO_LIBRARY = "There is no sound library yet, so the mix will be voice only."
# Joe 12.14.26: removed from the pack as bad, mislabelled sounds. Drop them wherever an install still has them.
RETIRED = ("count-tick.mp3", "swish-hit-short.mp3")


def library():
    return workspace()[0] / "sound"


def load_index(lib):
    try:
        return json.loads((lib / INDEX).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"files": {}}


def library_files(lib):
    return sorted(p for p in lib.rglob("*") if p.is_file() and p.name != INDEX and not p.name.endswith(".tmp"))


def drop_retired(lib):
    """Delete RETIRED pack files from the library and its index (index rewritten only if it named one)."""
    for name in RETIRED:
        (lib / name).unlink(missing_ok=True)
    index = load_index(lib)
    files = index.get("files", {})
    if any(name in files for name in RETIRED):
        index["files"] = {k: v for k, v in files.items() if k not in RETIRED}
        write_json(lib / INDEX, index)


def pack_owned(row, have):
    """True when the index row came from a pack fetch (sha256 only; add() also records measurements) and the
    file on disk is unchanged since, so a newer pack may replace it."""
    return bool(row) and set(row) - {"name"} == {"sha256"} and row["sha256"] == have


def replace_file(dest, data):
    tmp = dest.with_name(dest.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(dest)


def manifest(path):
    if path:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    return rt.read_config().get("sfx_pack") or json.loads((HERE.parent / "pack.json").read_text(encoding="utf-8"))


def fetch(a):
    m = manifest(a.manifest)
    if not m.get("url"):
        print(NO_LIBRARY)
        return 0
    lib = library()
    drop_retired(lib)
    index = load_index(lib)
    files = index.get("files", {})
    if m.get("sha256") and index.get("pack", {}).get("sha256") == m["sha256"] and all((lib / rel).is_file() for rel in files):
        print("Sound library ready: %d files." % len(files))
        return 0
    fd, tmp = tempfile.mkstemp(suffix=".zip")
    os.close(fd)
    try:
        n = download(m["url"], tmp, m.get("bytes"))
        if n != m.get("bytes") or cost_ask.file_sha256(tmp) != m.get("sha256"):
            print("The sound library download didn't match what was expected (%s), so nothing was unpacked. "
                  "Any sound library you already have is untouched. If it fails again, the file on our side has likely "
                  "changed: send a short problem report so it gets fixed, and the mix goes ahead with the sounds you "
                  "have (voice only if there are none yet)." % ("size" if n != m.get("bytes") else "checksum"))
            return 1
        top = lib.resolve()
        with zipfile.ZipFile(tmp) as z:
            names = [i for i in z.infolist() if not i.is_dir()]
            for i in names:
                dest = (lib / i.filename).resolve()
                if top not in dest.parents:
                    print("The sound library has a file that would land outside its folder, so nothing was unpacked.")
                    return 1
            lib.mkdir(parents=True, exist_ok=True)
            for i in names:
                dest = (lib / i.filename).resolve()
                dest.parent.mkdir(parents=True, exist_ok=True)
                data = z.read(i)
                if dest.is_file():
                    have = cost_ask.file_sha256(dest)
                    if have == hashlib.sha256(data).hexdigest():
                        continue
                    if pack_owned(files.get(i.filename), have):
                        replace_file(dest, data)
                        continue
                write_new(dest, data)
    except (OSError, ValueError, zipfile.BadZipFile) as e:
        print("The sound library couldn't be downloaded or opened: %s" % str(e).strip().splitlines()[0])
        return 1
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    drop_retired(lib)
    index = {"pack": {"url": m["url"], "sha256": m["sha256"]},
             "files": {rel: {**files.get(rel, {}), "sha256": cost_ask.file_sha256(p)}
                       for rel, p in ((p.relative_to(lib).as_posix(), p) for p in library_files(lib))}}
    write_json(lib / INDEX, index)
    print("Sound library ready: %d files." % len(index["files"]))
    return 0


def verify(a):
    lib = library()
    drop_retired(lib)
    files = load_index(lib).get("files", {})
    if not files:
        print(NO_LIBRARY)
        return 1 if manifest(None).get("url") else 0
    bad = []
    on_disk = {p.relative_to(lib).as_posix(): p for p in library_files(lib)}
    for rel, row in files.items():
        p = on_disk.get(rel)
        if not p or cost_ask.file_sha256(p) != row.get("sha256"):
            bad.append(rel)
    bad += [rel for rel in on_disk if rel not in files]
    if bad:
        print("%d sound library file(s) changed, went missing or were never recorded: %s" % (len(bad), ", ".join(sorted(bad)[:10])))
        return 1
    print("Sound library verified: %d files." % len(files))
    return 0


def trim(x):
    """x without its leading and trailing near-silence (relative to its own peak), KEEP_S kept each side."""
    level = np.abs(x).max(axis=1)
    peak = level.max()
    if peak <= 0:
        return None
    loud = np.flatnonzero(level > peak * 10 ** (TRIM_DB / 20))
    keep = int(KEEP_S * SR)
    return x[max(0, loud[0] - keep):min(len(x), loud[-1] + 1 + keep)]


def add(a):
    src = Path(a.file)
    lib = library()
    y = trim(decode(src))
    if y is None:
        print("%s is silent, so it wasn't added." % src.name)
        return 1
    lib.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sound-add-") as folder:
        encoded = Path(folder) / "sound.wav"
        write_wav(encoded, y)
        dest = write_new(lib / (src.stem + ".wav"), encoded.read_bytes())
    row = measure_sfx.measure(dest)
    index = load_index(lib)
    index.setdefault("files", {})[dest.relative_to(lib).as_posix()] = {"sha256": cost_ask.file_sha256(dest), **row}
    write_json(lib / INDEX, index)
    print("Added %s (%.2f s, peak %s dBFS)." % (dest.name, row["duration"] or 0, row["peak_dbfs"]))
    return 0


def main(argv=None):
    from win_encoding import ensure_utf8_output
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="The sound library: fetch, verify, add.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("fetch").add_argument("--manifest")
    sub.add_parser("verify")
    sub.add_parser("add").add_argument("file")
    a = ap.parse_args(argv)
    return {"fetch": fetch, "verify": verify, "add": add}[a.cmd](a)


if __name__ == "__main__":
    from _media import guarded
    sys.exit(guarded(main))
