"""The Cockpit (logic.ts) and the hub (hub_rows.py) read the same facts and reach the same step, at every step.

  <editor python> -X utf8 -I tests/editor/test_cockpit_sync.py      (needs node on PATH)
"""
import json, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "plugins/editor-superengine"
sys.dont_write_bytecode = True
sys.path[:0] = [str(PLUGIN / "skills/editor-doctor/scripts"), str(PLUGIN / "skills/_shared")]
import board_server  # noqa: E402
import hub_rows  # noqa: E402

VIEW = r"""
const fs = require("node:fs"), path = require("node:path"), {pathToFileURL} = require("node:url"), {stripTypeScriptTypes} = require("node:module");
(async () => {
  const [plugin, root, temp] = process.argv.slice(2), js = path.join(temp, "logic.mjs");
  fs.writeFileSync(js, stripTypeScriptTypes(fs.readFileSync(path.join(plugin, "hooks/mod/logic.ts"), "utf8")));
  const L = await import(pathToFileURL(js).href);
  const list = d => fs.existsSync(d) ? L.ok(fs.readdirSync(d, {withFileTypes: true}).map(e => { const s = fs.statSync(path.join(d, e.name));
    return {name: e.name, kind: e.isDirectory() ? "dir" : "file", size: e.isDirectory() ? 0 : s.size, mtimeMs: s.mtimeMs}; })) : L.missing();
  const videos = path.join(root, "videos");
  const reels = L.reelNames(list(videos)).map(name => { const dir = path.join(videos, name);
    const lists = Object.fromEntries(L.FOLDERS.map(f => [f, list(f === "root" ? dir : path.join(dir, f))]));
    const json = Object.fromEntries(L.JSON_FILES.map(n => [n, fs.existsSync(path.join(dir, n)) ? L.parseJson(L.ok(fs.readFileSync(path.join(dir, n), "utf8"))) : L.missing()]));
    return {name, lists, json, probe: {}}; });
  const input = {now: Date.now(), videos: list(videos), reels, acked: {}, configFound: true};
  const v = L.cockpit(input), stages = Object.fromEntries(reels.map(r => { const got = L.reelOf(r, input.now, undefined, {}); return [r.name, L.PARTS[got.part].name]; }));
  const open = L.BOARDS.map(b => L.act(b, v).phrase);
  console.log(JSON.stringify({current: v.reel, stages, order: L.STAGES.map(s => s.name), open, names: L.BOARDS.map(b => L.BOARD_NAME[b])}));
})();
"""

LONG = "A long reel name that the hero clips"


def main():
    with tempfile.TemporaryDirectory() as t:
        td = Path(t)
        ws = td / "ws"
        (ws / "editor").mkdir(parents=True)
        (ws / "editor/editor.config.json").write_text("{}", encoding="utf-8")
        (td / "view.js").write_text(VIEW, encoding="utf-8")
        clock = [time.time() - 3600]

        def put(reel, rel, body=None):
            p = ws / "videos" / reel / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(json.dumps(body if body is not None else {}), encoding="utf-8")
            clock[0] += 10
            os.utime(p, (clock[0], clock[0]))

        def both(label, reel, want):
            out = subprocess.run(["node", str(td / "view.js"), str(PLUGIN), str(ws), str(td)], capture_output=True,
                                 text=True, encoding="utf-8", check=True).stdout
            mod = json.loads(out.strip().splitlines()[-1])
            data = hub_rows.build(ws, render_frames=False)
            hub = {r["id"]: data["parts"][r["part"]]["name"] for r in data["reels"]}
            assert [data["parts"][r["part"]]["step_name"] for r in data["reels"]] == [r["stage"] for r in data["reels"]]
            assert mod["stages"] == hub, (label, "Cockpit", mod["stages"], "hub", hub)
            assert [s["name"] for s in data["stages"]] == mod["order"], (label, "stage order differs")
            newest = max(data["reels"], key=lambda r: r["activity"])["id"]
            assert mod["current"] == newest == reel, (label, "current reel", mod["current"], "hub picks", newest, "want", reel)
            assert mod["stages"][reel] == want, (label, mod["stages"][reel], "want", want)
            return mod

        a, b = LONG, "reel-b"
        put(a, "raw/take.mp4")
        order = both("recorded", a, "Cut")["order"]
        assert order == ["Record", "Cut", "Listen", "Colour", "What's on screen", "Sound", "Finish"], order
        put(a, "work/cuts.json")
        both("cut", a, "Listen")
        row = lambda: next(r for r in hub_rows.build(ws, render_frames=False)["reels"] if r["id"] == a)
        graded = lambda: row()["done"][order.index("Colour")]
        put(a, "grade.json", {"look": {"id": "none", "strength": 1.0}})
        put(a, "grade.json", {"look": {"id": "warm", "strength": 0.6}})
        assert not graded(), "grade.json alone exists from measuring, before any pick"
        put(a, "tweak-selection.json")
        put(a, "work/cuts.json")
        both("ear pass applied: Colour is optional, never the current step", a, "Pick the pictures")
        put(a, "grade-choice.json", {"choice": "skip"})
        assert graded(), "'no colour' is settled"
        put(a, "beat-map.state.json", {"sent_at": "2026-01-01T00:00:00Z", "beats": [{"scene": "x"}]})
        both("beat map sent", a, "Watch it move")   # no opening looks drawn
        put(a, "sketches.state.json", {"locked_at": None})
        both("opening looks drawn", a, "Opening look")
        put(a, "sketches.state.json", {"locked_at": "2026-01-01T00:00:00Z"})
        both("look locked", a, "Watch it move")
        put(a, "motion-review-selection.json", {"sections": [{"leave": True}]})
        both("motion approved", a, "Sound")
        put(a, "tweak-selection.json")
        both("a recut sends it back", a, "Listen")
        put(a, "work/cuts.json")
        both("recut applied: the pictures were picked on the old cut", a, "Pick the pictures")
        put(a, "beat-map.state.json", {"sent_at": "2026-01-02T00:00:00Z", "beats": [{"scene": "x"}]})
        both("pictures sent again: the graphics need another look", a, "Watch it move")
        put(a, "motion-review-selection.json", {"sections": [{"leave": True}]})
        both("graphics approved again", a, "Sound")
        put(a, "sound/final.mp4")
        both("mixed", a, "Final video")
        put(a, "renders/A master - 01.02.26.mp4")
        mod = both("finished", a, "Post")
        for phrase, name in zip(mod["open"], mod["names"]):
            want = {"Grade Board": f"Grade {a}", "What's on screen": f"Open What's on screen for {a}"}
            assert phrase == want.get(name, f"Open my {name} for {a}"), phrase
            assert name in (PLUGIN / "skills/editor-doctor/references/board-server.md").read_text(encoding="utf-8"), name
        put(b, "raw/take.mp4")
        both("two reels: the newer one", b, "Cut")
        put(a, "motion/review/card.json")  # activity only the Cockpit used to see
        both("two reels: work in motion/review", a, "Post")

        # the open hub page reads hub-data.json: the server rebuilds it once a reel file is newer
        hub_rows.refresh(ws, render_frames=False)
        data_path = ws / "editor/hub/hub-data.json"
        assert not board_server.hub_stale(ws / "videos", data_path)
        os.utime(data_path, (time.time() - 60,) * 2)
        put(b, "work/cuts.json")
        clock[0] = time.time()
        put(b, "work/edl.json")
        assert board_server.hub_stale(ws / "videos", data_path), "a new cut must reach the open hub"
    mod_source = (PLUGIN / "hooks/mod/register.ts").read_text(encoding="utf-8")
    assert "ui.status(" not in mod_source, "the status line under the text box is gone"
    print("ok test_cockpit_sync.py")


if __name__ == "__main__":
    main()
