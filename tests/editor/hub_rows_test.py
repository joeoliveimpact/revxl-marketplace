"""M9 stdlib proof: real temporary workspaces, configured paths and Cockpit snapshots."""
import contextlib
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
PLUGIN = Path(__file__).resolve().parents[2] / "plugins/editor-superengine"
SCRIPTS = PLUGIN / "skills/editor-doctor/scripts"
sys.path.insert(0, str(SCRIPTS))
import hub_rows as hub
sys.path.insert(0, str(PLUGIN / "skills/_shared"))


class GoldmineShapesTest(unittest.TestCase):
    """H-S17-2: titles come from manifest hook lines; odd export shapes never crash the hub refresh."""
    def gold(self, manifest, ranking):
        with tempfile.TemporaryDirectory() as t:
            rb = Path(t) / "reel-build"; rb.mkdir()
            for name, value in (("goldmine-run.json", {"manifest": "manifest.json",
                                                       "compute": {"popularity": "popularity.json"}}),
                                ("manifest.json", manifest),
                                ("popularity.json", {"corpus": {"reels_total": 3}, "breakout_ranking": ranking})):
                (rb / name).write_text(json.dumps(value), encoding="utf-8")
            with patch.object(hub.Path, "home", return_value=Path(t)):
                return hub.goldmine(Path(t))

    def test_titles(self):
        g = self.gold({"count": 2, "breakouts": [{"id": "A1", "hook_line": "Stop posting daily", "hook": "statement"},
                                                 {"id": "B2", "hook_line": "", "hook": "none"}]},
                      [{"shortcode": "A1"}, {"shortcode": "B2"}, {"shortcode": "C3", "title": "kept"}, "odd"])
        self.assertEqual([r["title"] if isinstance(r, dict) else r for r in g["ranking"]],
                         ["Stop posting daily", None, "kept", "odd"])

    def test_odd_shapes_do_not_crash(self):
        for manifest, ranking in (({"count": 1, "breakouts": None}, [{"shortcode": "A1"}]),
                                  ({"count": 1, "breakouts": [{"id": ["x"], "hook_line": "h"}]}, [{"shortcode": ["x"]}]),
                                  ({"count": 1, "breakouts": {"A1": {}}}, None)):
            g = self.gold(manifest, ranking)
            self.assertIsInstance(g["ranking"], list)
            self.assertTrue(all(r.get("title") is None for r in g["ranking"]))


class HubRowsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "editor").mkdir()
        (self.root / "editor/editor.config.json").write_text(
            json.dumps({"paths": {"videos": "media/reels", "editor": "boards"}}), encoding="utf-8")
        self.reel = self.root / "media/reels/New reel"
        self.reel.mkdir(parents=True)

    def row(self):
        # These unrelated user libraries are deliberately not consulted by this temp-only proof.
        with patch.object(hub, "goldmine", return_value=None), patch.object(hub, "style_rows", return_value=[]):
            return hub.build(self.root)["reels"][0]

    def test_plain_health_only_flags_chosen_handoff(self):
        # Copied from the S17W2 walk's status list; this proof never reads that workspace.
        status = [
            {"component": "machine", "level": "ok",
             "detail": "Windows 11 (10.0.26300) AMD64, no NVIDIA GPU, 31.7 GB RAM (4.9 GB free) [test masks: gpu,resolve]",
             "fix": None},
            {"component": "python", "level": "ok", "detail": "the editor's own Python 3.12.16 in its venv", "fix": None},
            {"component": "ffmpeg", "level": "ok", "detail": "ffmpeg 8.1.2 with zscale", "fix": None},
            {"component": "node", "level": "ok", "detail": "Node.js v22.23.4", "fix": None},
            {"component": "hyperframes", "level": "ok", "detail": "HyperFrames 0.8.184", "fix": None},
            {"component": "chrome", "level": "ok", "detail": "Chrome for rendering 152.0.7977.30", "fix": None},
            {"component": "cutout-model", "level": "ok", "detail": "u2net_human_seg: 1 file(s) match their sha256", "fix": None},
            {"component": "rvm", "level": "ok", "detail": "RVM cutout ready (torch + torchvision)", "fix": None},
            {"component": "transcriber", "level": "ok", "detail": "parakeet-cpu packages are installed and load", "fix": None},
            {"component": "model-parakeet", "level": "ok", "detail": "4 file(s) match their sha256", "fix": None},
            {"component": "align", "level": "ok", "detail": "align_words with wav2vec2: 7 file(s) match their sha256", "fix": None},
            {"component": "engine", "level": "ok", "detail": "parakeet-cpu (Windows without an NVIDIA GPU)", "fix": None},
            {"component": "resolve-installed", "level": "warn",
             "detail": "DaVinci Resolve isn't installed, so the Resolve hand-off stays off (optional)",
             "fix": "Nothing is needed for editing. For the Resolve hand-off, install DaVinci Resolve Studio 21.1 or newer from blackmagicdesign.com, then Claude re-runs the doctor."},
            {"component": "nle", "level": "ok", "detail": "none (the Resolve hand-off stays off)", "fix": None},
            {"component": "config", "level": "ok", "detail": "editor/editor.config.json is up to date", "fix": None},
        ]
        health = hub.plain_health(status, "none")
        self.assertEqual(len(health), 15)
        self.assertFalse(any(h["matters"] and h["level"] != "ok" for h in health))
        self.assertEqual([h["label"] for h in health],
                         ["This computer", "The editor's Python", "Video tools", "Motion renderer runtime",
                          "Motion renderer", "Render browser", "Cutout model", "Cutout for moving shots",
                          "Transcriber", "Transcription model", "Word timing", "Transcription engine",
                          "DaVinci Resolve", "Editor hand-off", "Editor settings"])
        self.assertEqual([health[i]["detail"] for i in (6, 9, 10)], ["Downloaded and checked."] * 3)
        self.assertEqual(health[0]["detail"], "Windows 11, no NVIDIA GPU, 31.7 GB RAM (4.9 GB free)")
        self.assertEqual([health[i]["detail"] for i in (1, 2, 3, 4, 5, 7, 11)], ["Ready."] * 7)
        self.assertEqual(health[8]["detail"], "Installed and working.")
        self.assertEqual(health[13]["detail"], "No editor hand-off chosen (you can ask for one later).")
        self.assertEqual(health[14]["detail"], "Your editor settings are up to date.")
        for original, h in zip(status, health):
            for key in ("component", "level", "fix"):
                self.assertEqual(h[key], original[key])
            self.assertNotRegex(h["detail"] + h["label"], r"sha256|test mask")
            self.assertNotRegex(h["detail"], r"/|\.json|venv|torch|AMD64|\d+\.\d+\.\d+|parakeet-cpu")
        self.assertIs(next(h for h in health if h["component"] == "resolve-installed")["matters"], False)
        health = hub.plain_health(status, "resolve")
        self.assertIs(next(h for h in health if h["component"] == "resolve-installed")["matters"], True)
        extra = hub.plain_health([dict(component=c, level="missing", detail="missing or damaged: model.bin", fix="Repair it")
                                  for c in ("gpu", "model-other", "resolve-edition", "resolve-version",
                                            "resolve-scripting", "other-tool")], "mcp")
        self.assertEqual([h["label"] for h in extra], ["Graphics card", "Transcription model", "DaVinci Resolve edition",
                                                       "DaVinci Resolve version", "DaVinci Resolve scripting", "Other tool"])
        self.assertTrue(all(h["detail"] == "Some of its files are missing or damaged." for h in extra))
        legacy = "STATUS ffmpeg warn Needs repair"
        self.assertEqual(hub.plain_health([legacy, None, 7], "none"), [legacy, None, 7])
        (self.root / "editor/.platform.json").write_bytes((json.dumps({"status": status}) + "\n").encode("utf-8"))
        cfg_path = self.root / "editor/editor.config.json"
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        cfg["nle"] = "none"
        cfg_path.write_bytes((json.dumps(cfg) + "\n").encode("utf-8"))
        with patch.object(hub, "goldmine", return_value=None), patch.object(hub, "style_rows", return_value=[]):
            health = hub.build(self.root)["health"]
        self.assertEqual(len(health), 15)
        self.assertFalse(any(h["matters"] and h["level"] != "ok" for h in health))
        self.assertTrue(all(h.get("label") for h in health))
        self.assertTrue(all("sha256" not in h["detail"] and "test mask" not in h["detail"] for h in health))
        for h in health:
            self.assertNotRegex(h["detail"], r"/|\.json|venv|torch|AMD64|\d+\.\d+\.\d+|parakeet-cpu")

    def test_plain_health_handoff_choices(self):
        for choice, expected in (("none", "No editor hand-off chosen (you can ask for one later)."),
                                 ("mcp", "Files for another editor"), ("resolve", "DaVinci Resolve")):
            with self.subTest(choice=choice):
                row = dict(component="nle", level="ok", detail=choice + " (chosen by you; the doctor keeps it)")
                self.assertEqual(hub.plain_health([row], choice)[0]["detail"], expected)

    def test_plain_health_machine_keeps_os_gpu_and_ram(self):
        for architecture in ("AMD64", "arm64", "x86_64"):
            with self.subTest(architecture=architecture):
                row = dict(component="machine", level="ok",
                           detail=f"macOS 15.2.1 {architecture}, NVIDIA GPU, 32 GB RAM (8 GB free)")
                self.assertEqual(hub.plain_health([row], "none")[0]["detail"],
                                 "macOS 15, NVIDIA GPU, 32 GB RAM (8 GB free)")

    def test_plain_health_warning_paths_keep_the_problem(self):
        for level in ("warn", "missing"):
            for filename in ("editor/editor.config.json", r"C:\editor\editor.config.json",
                             "editor.config.json", "/tmp/editor/config.dat"):
                with self.subTest(level=level, filename=filename):
                    row = dict(component="config", level=level,
                               detail=f"{filename} isn't valid JSON, so the doctor left it as it is", fix="Repair it")
                    result = hub.plain_health([row], "none")[0]
                    self.assertEqual(result["detail"], "a settings file isn't valid JSON, so the doctor left it as it is")
                    self.assertEqual(result["level"], level)
                    self.assertEqual(result["fix"], "Repair it")
        row = dict(component="ffmpeg", level="warn", detail="Video tools need a check")
        self.assertEqual(hub.plain_health([row], "none")[0]["detail"], "Video tools need a check")

    def test_record_layouts(self):
        for names, expected in [([], "Record"), (["RAW.mp4"], "Cut"),
                                (["raw/x.mp4"], "Cut"), (["raw/x.mp4", "raw/y.MOV"], "Cut"),
                                (["raw/x.mp4.tmp", "raw/y.txt"], "Record")]:
            with self.subTest(names=names):
                made = []
                for name in names:
                    p = self.reel / name
                    p.parent.mkdir(exist_ok=True)
                    p.write_bytes(b"")
                    made.append(p)
                self.assertEqual(self.row()["stage"], expected)
                for p in made:
                    p.unlink()

    def test_voice_only_mix_without_sketches_or_sound_board(self):
        (self.reel / "beat-map.state.json").write_bytes(b'{"sent_at": "now", "beats": []}')
        (self.reel / "motion-review-selection.json").write_bytes(b'{"none": true, "sections": []}')
        (self.reel / "sound").mkdir()
        (self.reel / "sound/final.mp4").write_bytes(b"mix")
        row = self.row()
        stages, _ = hub.cockpit_rules()
        for name in ("Opening look", "Watch it move", "Sound"):
            self.assertTrue(row["past"][next(i for i, s in enumerate(stages) if s["name"] == name)])
        self.assertIs(row["sound_board"], False)
        self.assertIs(row["sound_pass_ran"], True)
        self.assertIs(row["sound_voice_only"], True)
        sound = next(l for l in row["lanes"] if l["label"] == "Sound")
        self.assertEqual((sound["done"], sound["total"]), (1, 1))
        self.assertNotIn(".mp4", row["render_label"])
        (self.reel / "config.json").write_bytes(b"{}")
        self.assertIs(self.row()["sound_board"], True)

    def test_sound_pack_and_pass_are_independent(self):
        library = self.root / "boards/sound"
        library.mkdir(parents=True)
        index = library / "library-index.json"
        self.assertIs(self.row()["sound_pack_installed"], False)
        index.write_bytes(b'{"files": {"tick.wav": {"sha256": "fixture"}}}')
        self.assertIs(self.row()["sound_pack_installed"], False)
        (library / "tick.wav").write_bytes(b"sound")
        row = self.row()
        self.assertIs(row["sound_pack_installed"], True)
        self.assertIs(row["sound_pass_ran"], False)
        self.assertIs(row["sound_board"], False)
        (self.reel / "sound-selection.json").write_bytes(b"{}")
        self.assertIs(self.row()["sound_pass_ran"], False)   # sent, not mixed yet
        (self.reel / "sound").mkdir()
        (self.reel / "sound/final.mp4").write_bytes(b"mix")
        self.assertIs(self.row()["sound_pass_ran"], True)
        self.assertIs(self.row()["sound_voice_only"], True)
        for choice in ({"cues": [{"file": "tick.wav"}]}, {"bed": {"file": "music.mp3"}}):
            (self.reel / "sound-selection.json").write_bytes(json.dumps(choice).encode("utf-8"))
            self.assertIs(self.row()["sound_voice_only"], False)
        (self.reel / "sound-selection.json").unlink()
        (self.reel / "sound/final.mp4").write_bytes(b"mix")
        for bed, voice_only in (({"source": "music.mp3"}, False), ({"source": None}, True)):
            (self.reel / "sound/placement.json").write_bytes(json.dumps({"bed": bed, "cues": []}).encode("utf-8"))
            self.assertIs(self.row()["sound_voice_only"], voice_only)
        index.write_bytes(b"bad JSON")
        self.assertIs(self.row()["sound_pack_installed"], False)

    def test_only_post_remaining_is_ready_even_with_optional_lanes_untouched(self):
        self.assertIs(self.row()["ready_to_post"], False)
        (self.reel / "RAW.mp4").write_bytes(b"")
        (self.reel / "work").mkdir()
        (self.reel / "tweak-selection.json").write_bytes(b"{}")
        (self.reel / "work/cuts.json").write_bytes(b"{}")
        os.utime(self.reel / "tweak-selection.json", (100, 100))
        os.utime(self.reel / "work/cuts.json", (200, 200))
        (self.reel / "beat-map.state.json").write_bytes(b'{"sent_at": "now", "beats": []}')
        (self.reel / "sound-selection.json").write_bytes(b"{}")
        (self.reel / "motion-review-selection.json").write_bytes(b'{"none": true, "sections": []}')
        (self.reel / "renders").mkdir()
        (self.reel / "renders/New reel Master - 11.09.26.mp4").write_bytes(b"video")
        with patch.object(hub, "filmstrip", return_value=[]), patch.object(hub, "video_info", return_value={"streams": [{"codec_type": "video"}]}):
            row = self.row()
        self.assertEqual(row["stage_id"], "post")
        self.assertIs(row["ready_to_post"], True)
        self.assertEqual(next(l for l in row["lanes"] if l["label"] == "Grade")["done"], 0)

    def motion_row(self):
        (self.reel / "RAW.mp4").write_bytes(b"")
        (self.reel / "work").mkdir(exist_ok=True)
        (self.reel / "tweak-selection.json").write_bytes(b"{}")
        (self.reel / "work/cuts.json").write_bytes(b"{}")
        os.utime(self.reel / "tweak-selection.json", (100, 100))
        os.utime(self.reel / "work/cuts.json", (200, 200))

    def test_recording_alone_leaves_every_later_stage_unticked(self):
        (self.reel / "RAW.mp4").write_bytes(b"")
        row = self.row()
        self.assertEqual(row["stage"], "Cut")
        self.assertEqual(row["done"], [True, False, False, False, False, False, False])

    def test_cockpit_rules_read_all_stages_and_reject_unknown_json_predicate(self):
        stages, _ = hub.cockpit_rules()
        self.assertEqual([s["name"] for s in stages],
                         ["Record", "Cut", "Listen", "Colour", "Pick the pictures", "Opening look",
                          "Watch it move", "Sound", "Final video", "Post"])
        source = (PLUGIN / "hooks/mod/logic.ts").read_text(encoding="utf-8")
        with patch.object(hub.Path, "read_text", return_value=source.replace("when: sentWithoutScenes", "when: unknownPredicate")):
            with self.assertRaisesRegex(ValueError, "Unrecognised Cockpit JSON rule for Opening look"):
                hub.cockpit_rules()
        with patch.object(hub.Path, "read_text", return_value=source.replace("when: motionApproved", "when: unknownMotion")):
            with self.assertRaisesRegex(ValueError, "Unrecognised Cockpit JSON rule for Watch it move"):
                hub.cockpit_rules()
        with patch.object(hub.Path, "read_text", return_value=source.replace("when: motionNone", "when: unknownNone")):
            with self.assertRaisesRegex(ValueError, "Unrecognised Cockpit JSON rule for Watch it move"):
                hub.cockpit_rules()

    def test_motion_null_scenes_stay_pending_then_resend_with_scene(self):
        self.motion_row()
        p = self.reel / "beat-map.state.json"
        for beats in ([], [{"scene": None}, {}]):
            p.write_bytes(json.dumps({"sent_at": 0, "beats": beats}).encode("utf-8"))
            row = self.row()
            self.assertTrue(row["past"][5])
            self.assertFalse(row["past"][6])
            self.assertEqual(row["stage_id"], "motionreview")
        p.write_bytes(json.dumps({"sent_at": "later", "beats": [{"scene": None}, {"scene": "title"}]}).encode("utf-8"))
        row = self.row()
        self.assertFalse(row["past"][5])
        self.assertEqual(row["stage_id"], "motionreview")   # no opening looks drawn: that part does not apply
        (self.reel / "sketches.state.json").write_bytes(b"{}")
        self.assertEqual(self.row()["stage_id"], "sketches")

    def test_look_missing_or_malformed_beat_plans_require_locked_sketches(self):
        stages, _ = hub.cockpit_rules()
        rule = next(s["rule"] for s in stages if s["name"] == "Opening look")
        self.assertFalse(hub.stage_done(rule, {}, self.reel))
        states = [None, [], {}, {"sent_at": None, "beats": []}, {"beats": []}, {"sent_at": "now"},
                  {"sent_at": "now", "beats": {}}, {"sent_at": "now", "beats": [None]}]
        states += [{"sent_at": "now", "beats": [{"scene": scene}]} for scene in ("title", False, 0, "")]
        for state in states:
            (self.reel / "beat-map.state.json").write_bytes(json.dumps(state).encode("utf-8"))
            self.assertFalse(hub.stage_done(rule, {}, self.reel))
        (self.reel / "sketches.state.json").write_bytes(b'{"locked_at": "now"}')
        self.assertTrue(hub.stage_done(rule, {}, self.reel))

    def test_look_unlocked_locked_and_unreadable(self):
        stages, _ = hub.cockpit_rules()
        rule = next(s["rule"] for s in stages if s["name"] == "Opening look")
        (self.reel / "beat-map.state.json").write_bytes(b'{"sent_at": "now", "beats": []}')
        p = self.reel / "sketches.state.json"
        for content, expected in ((b"{}", True), (b'{"locked_at": "now"}', True), (b"bad JSON", False)):
            p.write_bytes(content)
            self.assertEqual(hub.stage_done(rule, {}, self.reel), expected)
        read_text = hub.Path.read_text
        def busy(path, *args, **kwargs):
            if path == p:
                raise PermissionError("busy")
            return read_text(path, *args, **kwargs)
        with patch.object(hub.Path, "read_text", busy):
            self.assertFalse(hub.stage_done(rule, {}, self.reel))

    def test_motion_lane_three_steps_and_current_approval(self):
        self.motion_row()
        self.reel.joinpath("beat-map.state.json").write_bytes(b'{"sent_at": 0, "beats": [{"scene": "title"}]}')
        self.reel.joinpath("sketches.state.json").write_bytes(b'{"locked_at": "now"}')
        review = self.reel / "motion/review/review.json"
        review.parent.mkdir(parents=True)
        review.write_bytes(b'{}')
        os.utime(review, (200, 200))
        selection = self.reel / "motion-review-selection.json"
        def lane(row):
            return next(l for l in row["lanes"] if l["label"] == "Motion")
        row = self.row()
        self.assertEqual(row["stage_id"], "motionreview")
        self.assertEqual((lane(row)["done"], lane(row)["total"]), (2, 3))
        for sections, stamp, expected in (([{"leave": True}], 100, False),
                                           ([{"leave": True}, {"leave": False}], 300, False),
                                           ([{"leave": 1}], 300, False), ([None], 300, False),
                                           ([{"leave": True}], 200, True)):
            selection.write_bytes(json.dumps({"sections": sections}).encode())
            os.utime(selection, (stamp, stamp))
            row = self.row()
            self.assertEqual(row["past"][6], expected)
            self.assertEqual((lane(row)["done"], lane(row)["total"]), (2 + expected, 3))
        self.reel.joinpath("beat-map.state.json").write_bytes(b'{"sent_at": 0, "beats": []}')
        row = self.row()
        self.assertEqual((lane(row)["done"], lane(row)["total"]), (3, 3))
        selection.write_bytes(b'{"none": true, "sections": []}')
        os.utime(selection, (100, 100))
        row = self.row()
        self.assertTrue(row["past"][6], "explicit none does not require review freshness")
        self.assertEqual((lane(row)["done"], lane(row)["total"]), (2, 2))

    def test_motion_completion_records(self):
        self.motion_row()
        (self.reel / "beat-map.state.json").write_bytes(
            b'{"sent_at": 0, "beats": [{"scene": null}, {"scene": null}]}')
        review = self.reel / "motion/review/review.json"
        review.parent.mkdir(parents=True)
        review.write_bytes(b'{}')
        os.utime(review, (200, 200))
        selection = self.reel / "motion-review-selection.json"
        for record, expected in ((None, False), ({"none": True, "sections": []}, True),
                                 ({"sections": [{"leave": True}, {"leave": True}]}, True),
                                 ({"sections": [{"leave": True}, {"leave": False, "note": "Larger text"}]}, False),
                                 ({"sections": []}, False), ({"none": 1, "sections": []}, False),
                                 ({"none": True, "sections": [{"leave": False}]}, False)):
            with self.subTest(record=record):
                if record is not None:
                    selection.write_bytes(json.dumps(record).encode("utf-8"))
                    os.utime(selection, (200, 200))
                row = self.row()
                self.assertEqual(row["past"][6], expected)
                lane = next(l for l in row["lanes"] if l["label"] == "Motion")
                self.assertEqual(lane["total"], 2 if record is not None and record.get("none") is True
                                 and record.get("sections") == [] else 3)

    def test_motion_unknown_review_timestamp_does_not_approve(self):
        stages, _ = hub.cockpit_rules()
        rule = next(s["rule"] for s in stages if s["name"] == "Watch it move")
        selection = self.reel / "motion-review-selection.json"
        selection.write_bytes(b'{"sections": [{"leave": true}]}')
        stat = hub.Path.stat
        def busy(path, *args, **kwargs):
            if path == self.reel / "motion/review/review.json":
                raise PermissionError("busy")
            return stat(path, *args, **kwargs)
        with patch.object(hub.Path, "stat", busy):
            self.assertFalse(hub.stage_done(rule, {}, self.reel))

    def test_a_reel_with_a_beat_map_is_past_the_ear_pass(self):
        (self.reel / "RAW.mp4").write_bytes(b"")
        (self.reel / "work").mkdir()
        (self.reel / "work" / "cuts.json").write_bytes(b"{}")
        self.assertEqual(self.row()["stage"], "Listen")
        (self.reel / "beat-map.state.json").write_bytes(b'{"sent_at": null}')  # signed off some other way
        self.assertEqual(self.row()["stage_id"], "beatmap")
        os.utime(self.reel / "beat-map.state.json", (50, 50))  # an older map, from before a new cut
        os.utime(self.reel / "work" / "cuts.json", (60, 60))
        self.assertEqual(self.row()["stage"], "Listen")
        os.utime(self.reel / "beat-map.state.json", (70, 70))
        selection = self.reel / "tweak-selection.json"  # marks sent and not cut yet: the ear pass is open again
        selection.write_bytes(b"{}")
        os.utime(self.reel / "work" / "cuts.json", (100, 100))
        os.utime(selection, (200, 200))
        self.assertEqual(self.row()["stage"], "Listen")

    def test_ear_pass_requires_an_applied_selection(self):
        (self.reel / "RAW.mp4").write_bytes(b"")
        (self.reel / "work").mkdir()
        selection = self.reel / "tweak-selection.json"
        selection.write_bytes(b"{}")
        os.utime(selection, (200, 200))
        for name in ("edl.json", "cuts.json"):
            p = self.reel / "work" / name
            p.write_bytes(b"{}")
            os.utime(p, (100, 100))
        self.assertEqual(self.row()["stage"], "Listen")
        self.assertFalse(self.row()["past"][2])
        for name in ("edl.json", "cuts.json"):
            p = self.reel / "work" / name
            for stamp in (200, 300):
                os.utime(p, (stamp, stamp))
                self.assertTrue(self.row()["past"][2])
            os.utime(p, (100, 100))

    def test_render_labels_are_plain_words(self):
        cases = [("renders/New reel Master - 11.08.26.mp4", "Final master"),
                 ("renders/New reel Preview 720p - 11.08.26.mp4", "Preview (720p)"),
                 ("work/renders/master-1.1x.mp4", "First cut"), ("RAW.mp4", "Your recording"),
                 ("raw/take.mp4", "Your recording"), ("work/other.mp4", "Latest render")]
        for name, expected in cases:
            with self.subTest(name=name):
                p = self.reel / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(b"video")
                with patch.object(hub, "filmstrip", return_value=[]), patch.object(hub, "video_info", return_value={}):
                    self.assertEqual(self.row()["render_label"], expected)
                p.unlink()
        self.assertEqual(self.row()["render_label"], "No render yet")

    def test_mix_label_keeps_preview_approval_key(self):
        preview = self.reel / "renders/New reel Preview 720p - INT13.mp4"
        final = self.reel / "sound/final.mp4"
        for p, stamp in ((preview, 100), (final, 200)):
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(b"video")
            os.utime(p, (stamp, stamp))
        with patch.object(hub, "filmstrip", return_value=[]):
            row = self.row()
            self.assertEqual(row["preview_label"], "Latest mix")
            self.assertEqual(row["preview_name"], preview.name)
            self.assertTrue(row["preview_url"].endswith("/sound/final.mp4"))
            preview.unlink()
            row = self.row()
            self.assertEqual(row["preview_label"], "Latest mix")
            self.assertEqual(row["preview_name"], "")

    def test_snapshot_open_send_then_ack(self):
        send = self.reel / "beat-map-selection.json"
        send.write_text('{"beats": []}', encoding="utf-8")
        at = int(time.time()) - 100
        os.utime(send, (at, at))
        snapshot = self.root / "boards/hub/cockpit-state.json"
        snapshot.parent.mkdir(parents=True)
        def save(acked):
            snapshot.write_text(json.dumps({"baseline": 1, "acked": acked}), encoding="utf-8")
        save({})
        row = self.row()
        self.assertEqual(row["waiting_on"], "you")   # nothing happens until the person types go
        self.assertEqual([(s["board"], s["mtimeMs"]) for s in row["open_sends"]], [("beatmap", at * 1000)])
        self.assertEqual(self.row()["open_sends"], row["open_sends"], "refresh never acknowledges a Send")
        save({"New reel/beat-map-selection.json": at * 1000})
        self.assertEqual(self.row()["open_sends"], [])
        self.assertEqual(self.row()["waiting_on"], "you")

    def test_brand_new_reel_intake_both_layouts(self):
        spec = importlib.util.spec_from_file_location(
            "prepare_reel", PLUGIN / "skills/reel-first-cuts/scripts/prepare_reel.py")
        intake = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(intake)
        for take in ("RAW.mp4", "raw/x.mp4"):
            with self.subTest(take=take):
                result = intake.prepare(self.root, "Fresh reel")
                folder = self.root / "media/reels/Fresh reel"
                self.assertEqual(result["mode"], "record")
                self.assertTrue((folder / "raw").is_dir())
                p = folder / take
                p.write_bytes(b"")
                with patch.object(hub, "goldmine", return_value=None), patch.object(hub, "style_rows", return_value=[]):
                    rows = hub.build(self.root)["reels"]
                self.assertEqual(next(r for r in rows if r["id"] == "Fresh reel")["stage"], "Cut")
                result = intake.prepare(self.root, "Fresh reel")
                self.assertEqual(result["mode"], "single")
                self.assertTrue((folder / "RAW.mp4").is_file())
                with patch.object(hub, "goldmine", return_value=None), patch.object(hub, "style_rows", return_value=[]):
                    rows = hub.build(self.root)["reels"]
                self.assertEqual(next(r for r in rows if r["id"] == "Fresh reel")["stage"], "Cut")
                self.assertTrue(p.is_file(), "intake preserves the original")
                for f in folder.rglob("*"):
                    if f.is_file():
                        f.unlink()
                (folder / "raw").rmdir()
                folder.rmdir()

    def test_several_recordings_stay_separate(self):
        spec = importlib.util.spec_from_file_location(
            "prepare_reel", PLUGIN / "skills/reel-first-cuts/scripts/prepare_reel.py")
        intake = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(intake)
        (self.reel / "raw").mkdir()
        for name in ("x.mp4", "y.mov"):
            (self.reel / "raw" / name).write_bytes(b"original")
        result = intake.prepare(self.root, self.reel.name)
        self.assertEqual(result["mode"], "several")
        self.assertEqual(len(result["sources"]), 2)
        self.assertFalse((self.reel / "RAW.mp4").exists())
        (self.reel / "RAW.mp4").write_bytes(b"older take")
        self.assertEqual(intake.prepare(self.root, self.reel.name)["mode"], "several")
        self.assertEqual((self.reel / "RAW.mp4").read_bytes(), b"older take")

    def test_single_take_copy_preserves_source_bytes_and_existing_raw(self):
        spec = importlib.util.spec_from_file_location(
            "prepare_reel", PLUGIN / "skills/reel-first-cuts/scripts/prepare_reel.py")
        intake = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(intake)
        (self.reel / "raw").mkdir()
        source = self.reel / "raw/x.mov"
        source.write_bytes(b"original recording")
        intake.prepare(self.root, self.reel.name)
        self.assertEqual(source.read_bytes(), b"original recording")
        self.assertEqual((self.reel / "RAW.mp4").read_bytes(), b"original recording")
        (self.reel / "RAW.mp4").write_bytes(b"existing raw")
        intake.prepare(self.root, self.reel.name)
        self.assertEqual((self.reel / "RAW.mp4").read_bytes(), b"existing raw")


class TruthTest(unittest.TestCase):
    """The hub says where a reel really is: finished elsewhere, marked posted, made from an older cut, being made."""
    setUp, row = HubRowsTest.setUp, HubRowsTest.row

    def put(self, name, value="x", age=None):
        path = self.reel / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value if isinstance(value, str) else json.dumps(value), encoding="utf-8")
        if age is not None:
            os.utime(path, (age, age))
        return path

    def final(self, age):
        self.put("renders/New reel Master - 12.01.26.mp4", age=age)
        with patch.object(hub, "filmstrip", return_value=[]), patch.object(
                hub, "video_info", return_value={"streams": [{"codec_type": "video"}]}):
            return self.row()

    def test_a_final_video_means_the_steps_before_it_are_past(self):
        self.put("work/cuts.json", "{}", age=100)   # ear pass and sound were approved in chat: no Send files
        row = self.final(age=200)
        self.assertEqual((row["stage"], row["stage_id"]), ("Finish", "post"))
        self.assertEqual(row["done"], [True, True, True, False, True, True, False])   # Colour is never filled in

    def test_a_finished_video_with_no_recording_left_never_says_record(self):
        row = self.final(age=200)
        self.assertEqual(row["stage"], "Finish")
        self.assertTrue(row["done"][0])

    def test_a_video_from_before_a_recut_proves_nothing_past_the_cut(self):
        self.put("work/cuts.json", "{}", age=300)
        row = self.final(age=200)
        self.assertEqual(row["stage"], "Listen")

    def test_marked_posted_is_done_and_can_be_reopened(self):
        self.put("work/cuts.json", "{}")
        self.put("reel-done.json", {"done": True, "date": "2026-12-30", "link": "https://example.test/r", "note": "n"})
        row = self.row()
        self.assertEqual((row["finished"], row["waiting_on"], row["ready_to_post"]), (True, "done", False))
        self.assertEqual(row["done"], [True, True, True, False, True, True, True])
        self.assertEqual(row["posted"], {"date": "2026-12-30", "link": "https://example.test/r", "note": "n"})
        self.put("reel-done.json", {"done": False})
        row = self.row()
        self.assertEqual((row["finished"], row["waiting_on"], row["stage"], row["posted"]), (False, "you", "Listen", None))

    def sent_reel(self):
        """A finished reel on the cut of t=500, every Send on it (times are seconds)."""
        for name, value, at in (("work/cuts.json", "{}", 500), ("tweak-selection.json", "{}", 450),
                                ("beat-map.state.json", {"sent_at": "x", "beats": [{"scene": "title"}]}, 600),
                                ("beat-map-selection.json", "{}", 600), ("sketches.state.json", {"locked_at": "x"}, 600),
                                ("motion-review-selection.json", {"sections": [{"leave": True}]}, 650),
                                ("sound-selection.json", {"cues": [{"id": "c1"}]}, 700), ("sound/placement.json", "{}", 700),
                                ("sound/final.mp4", "x", 710)):
            self.put(name, value, age=at)
        return self.final(age=750)

    def test_a_recut_reopens_every_step_tied_to_the_cut(self):
        row = self.sent_reel()
        self.assertEqual((row["stage"], row["stage_id"], row["again"]), ("Finish", "post", ""))
        self.put("work/cuts.json", "{}", age=900)   # changed in chat: nothing of theirs was sent
        row = self.final(age=750)
        self.assertEqual((row["stage"], row["again"], row["ready_to_post"]),
                         ("What's on screen", "Check your pictures again.", False))
        self.assertEqual(row["done"], [True, True, True, False, False, False, False])
        self.assertNotEqual(row["play_label"], "Final video")
        self.put("reel-done.json", {"done": True})
        self.assertEqual(self.final(age=750)["done"], [True, True, True, False, True, True, True], "posted stays done")

    def test_a_send_read_but_never_mixed_still_waits(self):
        now = time.time()
        self.put("work/cuts.json", "{}", age=now - 500)
        self.put("beat-map.state.json", {"sent_at": "x", "beats": []}, age=now - 400)
        self.put("motion-review-selection.json", {"none": True, "sections": []}, age=now - 400)
        sends = hub.cockpit_rules(PLUGIN)[1]
        waits = lambda: [x["board"] for x in hub.open_sends(self.reel, sends, 0, {"New reel/sound-selection.json": 9e12})]
        self.put("sound-selection.json", {"cues": [{"id": "c1"}]}, age=now - 300)
        self.assertEqual((waits(), self.row()["stage"]), (["sound"], "Sound"))
        self.put("sound/placement.json", "{}", age=now - 300)
        self.assertEqual((waits(), self.row()["stage"]), (["sound"], "Sound"), "killed after the bake")
        self.put("sound/final.mp4", age=now - 290)
        self.assertEqual((waits(), self.row()["stage"]), ([], "Finish"))
        self.put("sound-selection.json", {"cues": [], "bed": None}, age=now - 200)
        self.assertEqual((waits(), self.row()["stage"]), ([], "Finish"), "a read Send that asked for no sound")

    def test_no_timer_makes_a_step_done_and_quiet_reels_ask_nothing(self):
        now, day = time.time(), 86400
        self.put("work/cuts.json", "{}", age=now - 30 * day)
        self.put("beat-map.state.json", {"sent_at": "x", "beats": []}, age=now - 29 * day)
        self.put("motion-review-selection.json", {"none": True, "sections": []}, age=now - 29 * day)
        sends = hub.cockpit_rules(PLUGIN)[1]
        read = {"New reel/sound-selection.json": 9e12}
        waits = lambda acked=read: [x["board"] for x in hub.open_sends(self.reel, sends, 0, acked)]
        self.put("sound-selection.json", {"cues": [{"id": "c1"}]}, age=now - 3 * day)
        self.assertEqual((waits(), self.row()["stage"]), (["sound"], "Sound"), "read days ago, never mixed")
        self.put("sound-selection.json", {"cues": [{"id": "c1"}]}, age=now - 9 * day)
        self.assertEqual((waits(), self.row()["stage"], self.row()["ready_to_post"]), ([], "Sound", False), "quiet, not done")
        for choice in ({"music_request": "own"}, {"unassigned": [{"beat": "x"}]}):
            self.put("sound-selection.json", {"cues": [], "bed": None, **choice}, age=now - day)
            self.assertEqual((waits(), self.row()["stage"]), (["sound"], "Sound"), choice)
        self.put("sound-selection.json", {"cues": [], "bed": None, "unassigned": []}, age=now - day)
        self.assertEqual((waits(), self.row()["stage"]), ([], "Finish"), "no sound asked for")
        self.put("sound-selection.json", {"cues": [{"id": "c1"}]}, age=now - day)
        self.put("reel-done.json", {"done": True})
        self.assertEqual(waits({}), [], "posted")

    def test_an_approval_of_a_preview_made_again_does_not_count(self):
        sys.path.insert(0, str(PLUGIN / "skills/reel-canvas-build/scripts"))
        import compose
        review = {"approve": True, "preview": "a.mp4", "sent_at": "2026-12-01T10:00:00.000Z"}
        sent = 1796119200.0   # that moment, in seconds
        self.assertIsNone(compose.review_problem(review, "a.mp4", sent - 5))
        self.assertIsNotNone(compose.review_problem(review, "a.mp4", sent + 60), "the preview was made again since")

    def test_the_same_cut_written_again_keeps_its_date(self):
        sys.path.insert(0, str(PLUGIN / "skills/reel-first-cuts/scripts"))
        import gaps
        work = self.reel / "work"
        work.mkdir()
        cuts = {"fps": 30, "speed": 1.0, "segments": [{"src_in_f": 0, "src_out_f": 90, "out_in_f": 0, "out_out_f": 90}]}
        with patch.object(gaps.rt, "record_masters"):
            gaps.write_cuts(work, cuts)
            os.utime(work / "cuts.json", (500, 500))
            gaps.write_cuts(work, cuts)
            self.assertEqual((work / "cuts.json").stat().st_mtime, 500, "nothing changed: not a new cut")
            cuts["segments"][0]["src_out_f"] = 60
            gaps.write_cuts(work, cuts)
        self.assertGreater((work / "cuts.json").stat().st_mtime, 500)

    def test_an_approval_is_tied_to_the_file_that_was_on_show(self):
        sys.path.insert(0, str(PLUGIN / "skills/reel-canvas-build/scripts"))
        import compose
        video = self.put("renders/New reel Preview 720p - 12.01.26.mp4", "old take")
        stamp = lambda: [video.stat().st_size, video.stat().st_mtime_ns // 1000000]
        with patch.object(hub, "filmstrip", return_value=[]):
            seen = self.row()["preview_file"]
        review = {"approve": True, "preview": video.name, "sent_at": "2036-01-01T00:00:00Z", "preview_file": seen}
        self.assertIsNone(compose.review_problem(review, video.name, video.stat().st_mtime, stamp()))
        video.write_text("another take, same name", encoding="utf-8")   # rendered again before they pressed Approve
        self.assertIsNotNone(compose.review_problem(review, video.name, video.stat().st_mtime, stamp()))

    def test_a_board_made_from_an_older_cut_is_flagged(self):
        cuts = {"fps": 30, "segments": [{"src_in_f": 0, "src_out_f": 90}]}
        path = self.put("work/cuts.json", cuts)
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        same = {"speed": 1.0, "segments": [[1, 0, 90]]}
        self.put("beat-map.state.json", {"cut": same})
        self.put("config.json", {"voice_cut": {"cut": [30, 1.0, [[1, 0, 90]]]}})
        self.put("tweak-board.config.json", {"cuts_sha256": digest})
        self.assertEqual(self.row()["stale"], [])
        self.put("work/cuts.json", {"fps": 30, "segments": [{"src_in_f": 0, "src_out_f": 60}]})
        self.assertEqual(self.row()["stale"], ["beat-map", "tweak-board", "sound-board"])
        (self.reel / "work/cuts.json").unlink()
        self.assertEqual(self.row()["stale"], [], "no cut list: nothing to compare")

    def test_a_map_saved_without_a_cut_stamp_is_judged_as_the_render_judges_it(self):
        words = {"words": [{"word": w, "start": i * 1.0} for i, w in enumerate(("one", "two", "three"))]}
        beats = [{"start_f": 0, "speech_anchor": {"w0": 0, "w1": 0, "text": "one"}},
                 {"start_f": 30, "speech_anchor": {"w0": 1, "w1": 2, "text": "two three"}}]
        self.put("work/edit_map.cut.json", words)
        self.put("beat-map.state.json", {"fps": 30, "beats": beats}, age=100)
        self.put("work/cuts.json", {"fps": 30, "segments": []}, age=200)
        self.assertEqual(self.row()["stale"], [], "same words at the same times")
        words["words"][1]["word"] = "four"
        self.put("work/edit_map.cut.json", words)
        self.assertEqual(self.row()["stale"], ["beat-map"])
        self.put("work/cuts.json", {"fps": 30, "segments": []}, age=50)
        self.assertEqual(self.row()["stale"], [], "no newer cut than the map: nothing to judge")

    def test_a_sent_map_the_render_would_refuse_is_flagged(self):
        self.put("work/cuts.json", {"fps": 30, "speed": 1.0, "segments": [{"src_in_f": 0, "src_out_f": 60}]})
        self.put("beat-map.state.json", {"sent_at": "now", "cut": {"speed": 1.0, "segments": [[1, 0, 60]]}})
        self.put("beat-map-selection.json", {"cut": {"speed": 1.0, "segments": [[1, 0, 90]]}})
        self.assertEqual(self.row()["stale"], ["beat-map"])

    def test_a_board_with_nothing_in_it_is_not_ready(self):
        boards = self.row()["boards"]
        for board in ("cut-board", "tweak-board", "grade-board", "beat-map", "sketches", "motion-review",
                      "look-picker", "sound-board", "cover-picker", "trials", "review"):
            self.assertFalse(boards[board]["ready"], board)
        for name in ("cut-board.config.json", "tweak-board.config.json", "grade/grade-config.json",
                     "beat-map.state.json", "sketches.state.json", "work/look-picker.json", "config.json",
                     "cover/candidates.json", "trials/trials-report.json"):
            self.put(name, "{}")
        self.put("motion/review/review.json", {"cards": []})
        self.put("renders/New reel Preview 720p - 12.01.26.mp4")
        with patch.object(hub, "filmstrip", return_value=[]):
            boards = self.row()["boards"]
        self.assertFalse(boards["motion-review"]["ready"], "a review with no graphics has nothing to watch")
        self.put("motion/review/review.json", {"cards": [{}]})
        with patch.object(hub, "filmstrip", return_value=[]):
            boards = self.row()["boards"]
        self.assertEqual([b for b, v in boards.items() if "ready" in v and not v["ready"]], [])

    def test_the_beat_map_opens_from_its_last_send_alone(self):
        self.put("beat-map-selection.json", {"sent_at": "now"})
        self.assertTrue(self.row()["boards"]["beat-map"]["ready"])

    def test_a_send_waits_only_until_something_newer_shows_it_was_used(self):
        t = time.time() - 1000   # a reel being worked on: an untouched one asks nothing
        self.put("work/cuts.json", "{}", age=t + 200)
        self.put("cut-selection.json", "{}", age=t + 300)
        cut = lambda: self.row()["boards"]["cut-board"]
        self.assertEqual((cut()["waiting"], cut()["done"]), (True, False))
        self.put("work/cuts.json", "{}", age=t + 400)   # the re-cut it asked for
        self.assertEqual((cut()["waiting"], cut()["done"]), (False, True))
        self.put("cut-selection.json", "{}", age=t + 500)
        self.assertEqual((cut()["waiting"], cut()["done"]), (True, False))
        self.put("beat-map.state.json", {"sent_at": "now"}, age=t + 600)   # or work that came after it
        self.assertEqual((cut()["waiting"], cut()["done"]), (False, True))

    def test_the_no_graphics_note_is_not_a_send_and_a_look_choice_is_done_once_used(self):
        self.put("motion-review-selection.json", {"none": True, "sections": []})
        self.assertFalse(self.row()["boards"]["motion-review"]["waiting"])
        now = time.time()   # an old look choice is settled by its age alone
        self.put("look-picker-selection.json", "{}", age=now - 100)
        look = lambda: self.row()["boards"]["look-picker"]
        self.assertEqual((look()["waiting"], look()["done"]), (True, False))
        self.put("work/captions.json", "{}", age=now - 50)
        self.assertEqual((look()["waiting"], look()["done"]), (False, True))

    def test_working_note_is_believed_only_while_it_beats(self):
        now = time.time() * 1000
        self.put("working.json", {"what": "Making your preview", "started": now, "beat": now})
        row = self.row()
        self.assertEqual((row["waiting_on"], row["working"]["what"]), ("claude", "Making your preview"))
        self.put("working.json", {"what": "Making your preview", "started": now, "beat": now - 121000})
        row = self.row()
        self.assertEqual((row["waiting_on"], row["working"]), ("you", None))

    LONG = {"reel-first-cuts/scripts/transcribe_words.py": "Listening to your recording",
            "reel-first-cuts/scripts/render.py": "Cutting your video",
            "reel-first-cuts/scripts/takes.py": "Finding your best takes",
            "reel-first-cuts/scripts/sync.py": "Lining up your recordings",
            "reel-grade/scripts/make_grade.py": "Checking your colour",
            "reel-grade/scripts/looks_sheet.py": "Making your colour choices",
            "reel-canvas-build/scripts/auto_pick.py": "Drawing your pictures",
            "reel-canvas-build/scripts/face_crop.py": "Finding your face",
            "reel-sound-pass/scripts/mix.py": "Mixing the sound",
            "reel-sound-pass/scripts/bake.py": "Mixing the sound",
            "reel-cover/scripts/cover_pick.py": "Making your cover pictures",
            "reel-trials/scripts/trials.py": "Making trial versions"}

    def test_every_long_job_says_it_is_running(self):
        for rel, what in self.LONG.items():
            with self.subTest(script=rel):
                text = (PLUGIN / "skills" / rel).read_text(encoding="utf-8")
                entry = text[text.rindex('if __name__ == "__main__":'):]
                self.assertIn('with working_run("%s"):' % what, entry)

    def test_the_note_finds_the_reel_from_a_jobs_own_arguments(self):
        import heavy_job
        for name in ("work", "raw"):
            (self.reel / name).mkdir(exist_ok=True)
        (self.reel / "RAW.mp4").write_bytes(b"x")
        (self.reel / "work/renders").mkdir()
        (self.reel / "work/renders/master-1.mp4").write_bytes(b"x")
        for argv in (["--reel-dir", str(self.reel)], ["--reel-dir=" + str(self.reel)], ["--reel", "New reel"],
                     [str(self.reel / "work") + "/", str(self.reel / "RAW.mp4"), "--master"], [str(self.reel / "RAW.mp4")],
                     [str(self.reel / "work/renders/master-1.mp4"), "-o", "x.json"], ["mix", str(self.reel / "work")]):
            with self.subTest(argv=argv), contextlib.chdir(self.root), heavy_job.working_run("Cutting your video", argv):
                with patch.object(hub, "filmstrip", return_value=[]):
                    self.assertEqual(self.row()["working"]["what"], "Cutting your video", argv)
            self.assertFalse((self.reel / "working.json").exists())
        # a recording from somewhere else (even one in its own "raw" folder), written into the reel
        elsewhere = self.root / "card/raw"
        elsewhere.mkdir(parents=True)
        (elsewhere / "clip.mp4").write_bytes(b"x")
        ext, work = str(elsewhere / "clip.mp4"), str(self.reel / "work")
        for argv in ([ext, "-o", work + "/tx.json"], ["--video", ext, "--audio", ext, "--out", work], ["--out=" + work, ext]):
            self.assertEqual(heavy_job._reel_of(argv).resolve(), self.reel.resolve(), argv)
        other = self.root / "take.mp4"
        other.write_bytes(b"x")
        self.assertEqual(heavy_job._reel_of([str(other), str(self.reel / "RAW.mp4")]).resolve(), self.reel.resolve())
        for argv in ([], ["--selftest"], ["--reel-dir", str(self.root / "nowhere")], [str(self.root / "no.mp4")]):
            with self.subTest(argv=argv), heavy_job.working_run("x", argv):
                pass

    def test_a_note_that_cannot_be_written_never_fails_the_job(self):
        import heavy_job
        (self.reel / "working.json").mkdir()   # nothing can be written there
        ran = []
        with heavy_job.working(self.reel, "x"):
            ran.append(1)
        with heavy_job.working_run("x", ["--reel-dir", str(self.reel)]):
            ran.append(2)
        self.assertEqual(ran, [1, 2])

    def test_a_job_inside_a_job_leaves_the_first_words(self):
        import heavy_job
        with heavy_job.working(self.reel, "Making trial versions"):
            child = ("import sys; sys.path.insert(0, sys.argv[1]); import heavy_job\n"
                     "with heavy_job.working(sys.argv[2], 'Making your preview'): pass")
            subprocess.run([sys.executable, "-c", child, str(PLUGIN / "skills/_shared"), str(self.reel)], check=True)
            self.assertEqual(self.row()["working"]["what"], "Making trial versions")
        self.assertNotIn("EDITOR_SE_WORKING", os.environ)

    def test_a_killed_job_is_not_believed_for_long(self):
        old = time.time() * 1000 - 121000
        self.put("working.json", {"what": "Cutting your video", "started": old, "beat": old})
        self.assertEqual(self.row()["waiting_on"], "you")

    def test_a_running_job_writes_the_working_note_and_takes_it_away(self):
        import heavy_job
        note = self.reel / "working.json"
        with heavy_job.working(self.reel, "Making your preview"):
            self.assertEqual(self.row()["working"]["what"], "Making your preview")
        self.assertFalse(note.exists())
        with self.assertRaises(RuntimeError), heavy_job.working(self.reel, "y"):
            raise RuntimeError
        self.assertFalse(note.exists(), "a failed job leaves no note behind")


if __name__ == "__main__":
    unittest.main()
