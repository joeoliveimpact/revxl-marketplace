#!/usr/bin/env python3
"""fix_words --cta-check finds the project's word-fixes.json from a reel folder, and each reel keeps its own keyword.
usage: <editor python> -X utf8 -I tests/editor/cta_per_reel_test.py"""
import json, os, subprocess, sys, tempfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills/reel-first-cuts/scripts/fix_words.py"


def run(cwd, *args):
    p = subprocess.run([sys.executable, "-X", "utf8", "-I", str(SCRIPT), *args], cwd=cwd, capture_output=True,
                       text=True, encoding="utf-8")
    return p.returncode, p.stdout + p.stderr


with tempfile.TemporaryDirectory() as tmp:
    ws = Path(tmp) / "ws"
    (ws / "editor").mkdir(parents=True)
    (ws / "editor" / "editor.config.json").write_text("{}", encoding="utf-8")
    (ws / "editor" / "word-fixes.json").write_text(json.dumps({"cta": ["OLD"]}), encoding="utf-8")  # an old file
    reel = ws / "videos" / "r2"
    (reel / "work").mkdir(parents=True)
    words = reel / "work" / "edit_map.cut.json"
    words.write_text(json.dumps({"words": [{"word": "Comment"}, {"word": "GUIDE."}]}), encoding="utf-8")

    for cwd, rel in ((reel, "work/edit_map.cut.json"), (ws, str(words)), (tmp, str(words))):
        code, said = run(cwd, rel, "--cta-check")
        assert code == 1 and "CTA missing: OLD" in said and "no keyword of its own" in said, (cwd, code, said)
    code, said = run(reel, "work/edit_map.cut.json", "--cta-check", "--cta", "GUIDE")
    assert code == 0 and "CTA present: GUIDE" in said and "OLD" not in said, (code, said)
    code, said = run(ws, str(words), "--cta-check")  # remembered for this reel
    assert code == 0 and "CTA present: GUIDE" in said and "no keyword of its own" not in said, (code, said)
    assert json.loads((ws / "editor" / "word-fixes.json").read_text(encoding="utf-8")) == {"cta": ["OLD"]}

    # a keyword saved along with a fix does both
    code, said = run(reel, "work/edit_map.cut.json", "--cta", "PLAN", "--at", json.dumps({"1": "PLAN"}))
    assert code == 0 and "fixed 1 word" in said, (code, said)
    assert json.loads(words.read_text(encoding="utf-8"))["words"][1]["word"] == "PLAN.", words.read_text()
    assert json.loads((reel / "cta.json").read_text(encoding="utf-8")) == {"cta": ["PLAN"]}
    code, said = run(reel, "work/edit_map.cut.json", "--cta-check", "--at", json.dumps({"1": "X"}))
    assert code == 2 and "changes nothing" in said, (code, said)
print("cta_per_reel ok")
