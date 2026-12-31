"""FN-2b replacement contracts, using real temporary reel files (stdlib only)."""
import contextlib
import copy
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = (Path(__file__).resolve().parents[2] /
          "plugins/editor-superengine/skills/reel-canvas-build/scripts/make_beat_map.py")
SPEC = importlib.util.spec_from_file_location("make_beat_map", SCRIPT)
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)
schema = builder.beat_schema


def put(path, value):
    path.write_bytes((json.dumps(value, ensure_ascii=False) + "\n").encode("utf-8"))


class KeepPicks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.reel = Path(self.tmp.name) / "demo"
        (self.reel / "work").mkdir(parents=True)
        self.words = "Three big wins today We grew forty percent Please sign up now".split()
        put(self.reel / schema.DEFAULT_WORDS, {"words": [
            {"word": w, "start": i * 0.5, "end": i * 0.5 + 0.4}
            for i, w in enumerate(self.words)]})
        put(self.reel / "work/cuts.json", {"fps": 30, "segments": [{"out_out_f": 180}]})
        self.plan = {"beats": [
            {"w0": 0, "w1": 3, "layout": "full", "value": 3},
            {"w0": 4, "w1": 7, "layout": "split"},
            {"w0": 8, "w1": 11, "layout": "stack"}]}
        self.planf = self.reel / "work/plan.json"
        self.out = self.reel / builder.OUT_NAME
        self.invoke(replace=False)

    def invoke(self, replace=True):
        put(self.planf, self.plan)
        args = ["--reel-dir", str(self.reel), "--plan", str(self.planf)]
        if replace:
            args.append("--replace")
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = builder.main(args)
        self.assertEqual(code, 0, buf.getvalue())
        doc = json.loads(self.out.read_text(encoding="utf-8"))
        schema.validate_beat_map(doc, self.words)
        self.assertTrue(buf.getvalue().splitlines()[-1].startswith("✓ Beat map ready:"))
        self.assertNotIn(b"\r", self.out.read_bytes())
        return doc, buf.getvalue()

    def picks(self, indexes=(0,)):
        doc = json.loads(self.out.read_text(encoding="utf-8"))
        for i in indexes:
            beat = doc["beats"][i]
            beat.update(scene={"id": "callout", "slots": {"text": "Keep this"}},
                        broll={"src": "broll/own.mp4", "in": 0,
                               "out": beat["end_f"] - beat["start_f"], "fit": "cover", "ledger_id": "f01"},
                        transition={"type": "fade", "edge": "in", "at_cut_frame": None, "dur_frames": 3},
                        layout="pip", value=9)
            doc["notes"][beat["id"]] = "Please keep this note"
        doc["sent_at"] = "2026-11-01T12:00:00Z"
        schema.validate_beat_map(doc, self.words)
        put(self.out, doc)
        return doc

    def test_K1_same_plan_keeps_all_picks(self):
        old = self.picks()
        before = self.out.read_bytes()
        doc, said = self.invoke()
        self.assertEqual(doc["beats"][0], old["beats"][0])
        self.assertEqual(doc["notes"], old["notes"])
        self.assertEqual(doc["proposed"]["b_001"]["layout"], "full")
        self.assertEqual(doc["proposed"]["b_001"]["value"], 3)
        self.assertIsNone(doc["sent_at"])
        self.assertEqual((self.reel / builder.PREV_NAME).read_bytes(), before)
        self.assertEqual(said.splitlines()[:-1], ["Kept your picks on 1 of 1 beats."])

    def test_K2_changed_words_report_each_lost_pick(self):
        old = self.picks((0, 1))
        self.plan["beats"][1]["w1"] = 6
        doc, said = self.invoke()
        self.assertEqual(doc["beats"][0], old["beats"][0])
        self.assertIsNone(doc["beats"][1]["scene"])
        self.assertIn("Kept your picks on 1 of 2 beats.", said)
        for name in ("B-roll", "scene", "transition", "layout", "number", "note"):
            self.assertTrue(any(name.lower() in line.lower() and '"We grew forty percent"' in line
                                and "words changed" in line for line in said.splitlines()), said)
        self.assertNotIn("b_00", said)

    def test_K3_changed_duration_only_drops_broll(self):
        old = self.picks()
        self.plan["beats"][1]["w0"] = 5
        doc, said = self.invoke()
        self.assertIsNone(doc["beats"][0]["broll"])
        self.assertEqual(doc["beats"][0]["scene"], old["beats"][0]["scene"])
        self.assertEqual(doc["notes"], old["notes"])
        self.assertIn("B-roll", said)
        self.assertIn("different length", said)

    def test_K4_absent_plan_marks_keep_only_matched_words(self):
        old = json.loads(self.out.read_text())
        old["word_marks"] = [{"w": 1, "mark": "key"}, {"w": 7, "mark": "emph"}]
        put(self.out, old)
        self.plan["beats"][1]["w1"] = 6
        doc, said = self.invoke()
        self.assertEqual(doc["word_marks"], [{"w": 1, "mark": "key"}])
        self.assertIn('"percent"', said)
        self.assertIn("mark", said.lower())

    def test_K4_explicit_plan_marks_win_and_report_old_marks(self):
        old = json.loads(self.out.read_text())
        old["word_marks"] = [{"w": 1, "mark": "key"}, {"w": 7, "mark": "emph"}]
        put(self.out, old)
        self.plan["word_marks"] = [{"w": 1, "mark": "key"}, {"w": 8, "mark": "cta"}]
        doc, said = self.invoke()
        self.assertEqual(doc["word_marks"], self.plan["word_marks"])
        self.assertIn('"percent"', said)
        self.assertIn("new plan", said)
        self.assertNotIn('"big"', said)

    def test_K5_unreadable_old_document_keeps_backup_and_reports(self):
        for bad in (b"{broken", b"[]", b"null", b"\xff", b"[" * 3000 + b"]" * 3000):
            with self.subTest(old=bad[:20], length=len(bad)):
                self.out.write_bytes(bad)
                _, said = self.invoke()
                self.assertEqual((self.reel / builder.PREV_NAME).read_bytes(), bad)
                self.assertEqual(len(said.splitlines()), 2, said)
                self.assertIn("old picks could not be read", said.lower())

    def test_K6_document_choices_are_carried(self):
        old = json.loads(self.out.read_text())
        choices = {"edit_style": {"style": "punch-in"}, "caption_style": {"style": "clean"},
                   "transitions": {"allowed": ["fade"], "sfx_pair": False},
                   "cta_reminder": {"at_s": 4, "hold_s": 1, "gain": 1, "keyword": "GO"},
                   "holds": [{"at_f": 40, "reason": "Let it land"}],
                   "loops": [{"question": "How?", "on_screen": "How?", "setup_f": 0,
                              "updates_f": [30], "closure_f": 90, "closure_words": "We grew", "cta_f": 150}]}
        old.update(choices)
        schema.validate_beat_map(old, self.words)
        put(self.out, old)
        doc, _ = self.invoke()
        for key, value in choices.items():
            self.assertEqual(doc.get(key), value, key)

    def test_K7_first_build_and_refusal_are_unchanged(self):
        self.assertFalse((self.reel / builder.PREV_NAME).exists())
        before = self.out.read_bytes()
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = builder.main(["--reel-dir", str(self.reel), "--plan", str(self.planf)])
        self.assertEqual(code, 1)
        self.assertIn(builder.REFUSE, buf.getvalue())
        self.assertEqual(self.out.read_bytes(), before)
        self.assertFalse((self.reel / builder.PREV_NAME).exists())

    def test_hidden_areas_survive_deleted_and_renumbered_beats(self):
        old = json.loads(self.out.read_text())
        masks = {"f03": [{"x": .1, "y": .2, "w": .3, "h": .1, "kind": "blur"}], "f04": []}
        old["broll_masks"] = masks
        put(self.out, old)
        del self.plan["beats"][0]
        doc, said = self.invoke()
        self.assertEqual(doc["broll_masks"], masks)
        self.assertNotIn("Couldn't keep", said)

    def test_plan_defaults_change_and_notes_follow_renumbered_beats(self):
        old = self.picks((1,))
        self.plan["beats"][0].update(layout="stack", value=40)
        self.plan["beats"].insert(1, {"w0": 1, "w1": 2, "layout": "overlay"})
        doc, said = self.invoke()
        self.assertEqual((doc["beats"][0]["layout"], doc["beats"][0]["value"]), ("stack", 40))
        self.assertEqual(doc["notes"], {"b_003": old["notes"]["b_002"]})
        self.assertEqual(doc["beats"][2]["scene"], old["beats"][1]["scene"])
        self.assertNotIn("Couldn't keep", said)

    def test_deleted_beat_reports_all_picks(self):
        self.picks((1,))
        del self.plan["beats"][1]
        _, said = self.invoke()
        self.assertIn("no longer exists", said)
        self.assertEqual(sum("Couldn't keep" in line for line in said.splitlines()), 6)

    def test_invalid_values_roll_back_individually(self):
        old = self.picks()
        old["beats"][0]["scene"] = {"id": "callout", "slots": {"text": 42}}
        old["edit_style"] = "invalid"
        old["notes"]["b_001"] = 42
        put(self.out, old)
        doc, said = self.invoke()
        self.assertIsNone(doc["beats"][0]["scene"])
        self.assertEqual(doc["beats"][0]["broll"], old["beats"][0]["broll"])
        self.assertNotIn("edit_style", doc)
        self.assertEqual(doc["notes"], {})
        for name in ("scene", "editing style", "note"):
            self.assertIn(name, said)
        self.assertNotIn("edit_style", said)
        self.assertNotIn("b_001", said)

    def test_matching_text_and_overlay_kind_must_agree(self):
        for change in ("text", "overlay"):
            with self.subTest(change=change):
                old = self.picks()
                if change == "text":
                    old["beats"][0]["speech_anchor"]["text"] = "Different words were here"
                else:
                    old["beats"][0]["layout"] = "overlay"
                put(self.out, old)
                doc, said = self.invoke()
                self.assertIsNone(doc["beats"][0]["scene"])
                self.assertIn("Couldn't keep", said)
                reason = "the beat's words changed" if change == "text" else "the beat's layout type changed"
                self.assertIn(reason, said)
                if change == "overlay":
                    self.assertNotIn("the beat's words changed", said)

    def test_document_beat_keys_remap_and_missing_references_report(self):
        old = json.loads(self.out.read_text())
        old["edit_style"] = {"beats": {"b_002": {"scale": 1.1}}}
        old["needs"] = "Please add a chart"
        put(self.out, old)
        self.plan["beats"].insert(1, {"w0": 1, "w1": 2, "layout": "overlay"})
        doc, said = self.invoke()
        self.assertEqual(doc.get("edit_style"), {"beats": {"b_003": {"scale": 1.1}}})
        self.assertEqual(doc["needs"], "Please add a chart")
        self.assertNotIn("Couldn't keep", said)
        del self.plan["beats"][2]
        doc, said = self.invoke()
        self.assertNotIn("edit_style", doc)
        self.assertIn("editing style", said)
        self.assertNotIn("edit_style", said)
        self.assertIn("no longer exists", said)

    def test_empty_old_needs_stays_empty_without_a_warning(self):
        doc, said = self.invoke()
        self.assertEqual(doc["needs"], "")
        self.assertNotIn("Couldn't keep", said)

    def test_gap_mark_kept_only_when_every_old_beat_matches(self):
        self.plan["beats"][0]["w1"] = 1
        old, _ = self.invoke()
        mark = {"w": 2, "mark": "emph"}
        old["word_marks"] = [mark]
        put(self.out, old)
        doc, said = self.invoke()
        self.assertEqual(doc["word_marks"], [mark])
        self.assertNotIn("Couldn't keep", said)
        self.plan["beats"][1]["w1"] = 6
        doc, said = self.invoke()
        self.assertEqual(doc["word_marks"], [])
        self.assertIn('mark on "wins"', said)
        self.assertIn("words changed", said)

    def test_gap_mark_outside_word_list_is_reported(self):
        old = json.loads(self.out.read_text())
        old["word_marks"] = [{"w": 12, "mark": "emph"}]
        put(self.out, old)
        doc, said = self.invoke()
        self.assertEqual(doc["word_marks"], [])
        self.assertIn("Couldn't keep your mark", said)

    def test_document_choices_use_plain_names_and_document_reasons(self):
        for key, name, value in (
                ("edit_style", "editing style", []),
                ("caption_style", "caption look", {"beats": {"b_002": {}}}),
                ("loops", "open questions", "invalid"),
                ("transitions", "transition settings", {"allowed": ["invalid"]}),
                ("cta_reminder", "keyword reminder", {}),
                ("holds", "holds", [{}]),
                ("needs", "note to Claude", 42)):
            with self.subTest(choice=key):
                self.invoke()
                old = json.loads(self.out.read_text())
                old[key] = value
                put(self.out, old)
                original_beats = self.plan["beats"]
                self.plan["beats"] = [original_beats[0], original_beats[-1]]
                try:
                    doc, said = self.invoke()
                finally:
                    self.plan["beats"] = original_beats
                self.assertIn(f"Couldn't keep your {name}:", said)
                if key != "holds":
                    self.assertNotIn(f"your {key}:", said)
                self.assertNotIn("for this beat", said)
                if key == "needs":
                    self.assertEqual(doc["needs"], "")
                else:
                    self.assertNotIn(key, doc)

    def test_unreadable_anchor_is_named_a_beat(self):
        for text in ("", "   ", None):
            with self.subTest(text=text):
                old = self.picks()
                old["beats"][0]["speech_anchor"]["text"] = text
                put(self.out, old)
                _, said = self.invoke()
                self.assertIn("Couldn't keep your scene on a beat:", said)
                self.assertNotIn('on ""', said)

    def test_invalid_old_marks_do_not_drop_valid_marks(self):
        old = json.loads(self.out.read_text())
        old["word_marks"] = [{"w": 1, "mark": "key"}, {"w": 2, "mark": "invalid"}]
        put(self.out, old)
        doc, said = self.invoke()
        self.assertEqual(doc["word_marks"], [{"w": 1, "mark": "key"}])
        self.assertIn('"wins"', said)
        self.assertIn("mark", said)

    # ---- council 1: a re-cut or rebuild never loses or moves a user's marks ---------------------------------
    def claude_picked(self, i, note=None, sent=True, **look):
        """The map as the picks engine leaves it: Claude's look on beat i, as proposed, untouched by the user."""
        doc = json.loads(self.out.read_text(encoding="utf-8"))
        beat = doc["beats"][i]
        beat.update(copy.deepcopy(look))
        doc["proposed"][beat["id"]]["pick"] = {k: copy.deepcopy(beat[k])
                                              for k in ("layout", "value", "scene", "broll", "you") if k in beat}
        if note:
            doc["notes"][beat["id"]] = note
        doc["sent_at"] = "2026-12-30T10:00:00Z" if sent else None
        put(self.out, doc)
        return doc

    SIGN = {"id": "callout", "slots": {"text": "grew"}, "params": {}}

    def recut(self, drop):
        """A new cut with word `drop` removed: every later word is one place and half a second earlier."""
        del self.words[drop]
        put(self.reel / schema.DEFAULT_WORDS, {"words": [
            {"word": w, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, w in enumerate(self.words)]})
        put(self.reel / "work/cuts.json", {"fps": 30, "speed": 1.0, "segments": [
            {"src_in_f": 0, "src_out_f": 165, "out_in_f": 0, "out_out_f": 165}]})

    def test_kept_graphic_survives_a_rebuild(self):
        self.claude_picked(1, "[keep]", layout="full", scene=self.SIGN)
        doc, _ = self.invoke()
        self.assertEqual(doc["beats"][1]["scene"], self.SIGN)
        self.assertTrue(doc["notes"]["b_002"].startswith("[keep]"))

    def test_a_sent_look_survives_a_rebuild_with_you_after_its_layout(self):
        self.claude_picked(1, layout="full", scene=self.SIGN, you="front")   # sent: unmarked means Keep
        doc, said = self.invoke()
        beat = doc["beats"][1]
        self.assertEqual((beat["layout"], beat["scene"], beat.get("you")), ("full", self.SIGN, "front"), said)

    def test_word_removed_early_keeps_later_marks(self):
        self.claude_picked(1, "[keep]", layout="full", scene=self.SIGN)
        self.claude_picked(2, "[change] make it a sign")
        old = json.loads(self.out.read_text(encoding="utf-8"))
        old["word_marks"] = [{"w": 7, "mark": "key"}, {"w": 11, "mark": "cta"}]
        old["edit_style"] = {"style": "punch-in", "moves": {"word_punches": {"picks": [1, 6]}}}
        put(self.out, old)
        self.recut(1)   # "big" goes
        self.plan["beats"] = [{"w0": 0, "w1": 2, "layout": "full"}, {"w0": 3, "w1": 6, "layout": "split"},
                              {"w0": 7, "w1": 10, "layout": "stack"}]
        doc, said = self.invoke()
        self.assertEqual(doc["beats"][1]["scene"], self.SIGN, said)
        self.assertTrue(doc["notes"]["b_002"].startswith("[keep]"), said)
        self.assertEqual(doc["notes"]["b_003"], "[change] make it a sign", said)
        self.assertEqual(doc["word_marks"], [{"w": 6, "mark": "key"}, {"w": 10, "mark": "cta"}], said)
        self.assertEqual(doc["edit_style"]["moves"]["word_punches"]["picks"], [5], said)   # "forty"; "big" is gone
        self.assertIn('zoom on "big"', said)

    def test_one_of_two_same_sentences_gone_is_told_not_guessed(self):
        self.words[:] = "Follow for more today We grew forty percent Follow for more today".split()
        put(self.reel / schema.DEFAULT_WORDS, {"words": [
            {"word": w, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, w in enumerate(self.words)]})
        self.invoke()
        self.claude_picked(0, "[change] bigger", sent=False)
        del self.words[0:4]
        put(self.reel / schema.DEFAULT_WORDS, {"words": [
            {"word": w, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, w in enumerate(self.words)]})
        put(self.reel / "work/cuts.json", {"fps": 30, "speed": 1.0, "segments": [{"out_out_f": 120}]})
        self.plan["beats"] = [{"w0": 0, "w1": 3, "layout": "full"}, {"w0": 4, "w1": 7, "layout": "full"}]
        doc, said = self.invoke()
        self.assertEqual(doc["notes"], {}, said)
        self.assertIn("Couldn't keep your note on \"Follow for more today\"", said)

    def test_picture_ideas_move_with_their_sentence_not_their_number(self):
        entry = lambda word: {"word": word, "need": "money"}  # noqa: E731
        put(self.reel / "work/line-jobs.json", {"b_001": "hook", "b_002": entry("forty"), "b_003": entry("sign")})
        put(self.reel / "work/auto-pick.json", {"beats": [{"beat_id": f"b_00{i}", "line": " ".join(self.words[a:a + 4]),
                                                          "need": "money"} for i, a in ((1, 0), (2, 4), (3, 8))]})
        for i in range(4):
            self.recut(0)   # the whole first line is cut: every later line moves up a number
        self.plan["beats"] = [{"w0": 0, "w1": 3, "layout": "split"}, {"w0": 4, "w1": 7, "layout": "stack"}]
        doc, said = self.invoke()
        jobs = json.loads((self.reel / "work/line-jobs.json").read_text(encoding="utf-8"))
        self.assertEqual((jobs.get("b_001"), jobs.get("b_002"), "b_003" in jobs), (entry("forty"), entry("sign"), False),
                         jobs)
        self.assertEqual(jobs.get("old:b_001"), {"line": "Three big wins today", "entry": "hook"}, jobs)
        self.assertIn('picture idea for "Three big wins today', said)
        rows = json.loads((self.reel / "work/auto-pick.json").read_text(encoding="utf-8"))["beats"]
        self.assertEqual([r["beat_id"] for r in rows], ["old:b_001", "b_001", "b_002"])

    def test_a_picture_idea_whose_words_changed_is_set_aside_and_named(self):
        put(self.reel / "work/line-jobs.json", {"b_002": {"word": "forty"}, "b_003": "cta"})
        self.plan["beats"][1]["w1"] = 6
        doc, said = self.invoke()
        jobs = json.loads((self.reel / "work/line-jobs.json").read_text(encoding="utf-8"))
        self.assertEqual(sorted(jobs), ["b_003", "old:b_002"], jobs)
        self.assertIn('picture idea for "We grew forty percent"', said)

    def test_a_send_from_before_a_new_cut_is_refused_at_render(self):
        sys.path.insert(0, str(SCRIPT.parent))
        import compose
        for legacy in (False, True):
            with self.subTest(map="made before the cut was stamped" if legacy else "stamped"):
                cuts = {"fps": 30, "speed": 1.0, "segments": [{"src_in_f": 0, "src_out_f": 180,
                                                                "out_in_f": 0, "out_out_f": 180}]}
                put(self.reel / "work/cuts.json", cuts)
                put(self.reel / schema.DEFAULT_WORDS, {"words": [
                    {"word": w, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, w in enumerate(self.words)]})
                doc, _ = self.invoke()
                doc["sent_at"] = "2026-12-30T10:00:00Z"
                if legacy:
                    doc.pop("cut", None)
                send = self.reel / "beat-map-selection.json"
                put(send, doc)
                (self.reel / "work/renders").mkdir(exist_ok=True)
                (self.reel / "work/renders/master-100x.mp4").write_bytes(b"x")
                compose.load_inputs(self.reel)   # the cut it was sent for: fine
                # The pause moves from before line 2 to after it: same words, order and length.
                put(self.reel / schema.DEFAULT_WORDS, {"words": [
                    {"word": w, "start": i * 0.5 - (0.4 if 4 <= i <= 7 else 0), "end": i * 0.5 + 0.1}
                    for i, w in enumerate(self.words)]})
                cuts["segments"][0].update(src_in_f=12, src_out_f=192)
                put(self.reel / "work/cuts.json", cuts)
                os.utime(send, (1, 1))   # the cut is newer than the Send
                with self.assertRaises(compose.Stop) as stop:
                    compose.load_inputs(self.reel)
                self.assertIn("cut changed", str(stop.exception.lines))
                # A word cut out instead: the same plain reason, not what no longer matches.
                put(self.reel / schema.DEFAULT_WORDS, {"words": [
                    {"word": w, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, w in enumerate(self.words[1:])]})
                cuts["segments"][0].update(src_out_f=165, out_out_f=165)
                put(self.reel / "work/cuts.json", cuts)
                with self.assertRaises(compose.Stop) as stop:
                    compose.load_inputs(self.reel)
                self.assertIn("cut changed", str(stop.exception.lines))
                self.assertNotIn("does not match", str(stop.exception.lines))


    # ---- council 2: signs and units, trimmed pauses, hidden details, proof lines ----------------------------------
    def say(self, text, gap=None):
        """The cut word list says `text`; `gap` = (word index, seconds) trims or adds a pause before that word."""
        self.words[:] = text.split()
        at = lambda i: round(i * 0.5 + (gap[1] if gap and i >= gap[0] else 0), 3)  # noqa: E731
        put(self.reel / schema.DEFAULT_WORDS, {"words": [
            {"word": w, "start": at(i), "end": round(at(i) + 0.4, 3)} for i, w in enumerate(self.words)]})
        total = 180 + (round(gap[1] * 30) if gap else 0)
        put(self.reel / "work/cuts.json", {"fps": 30, "speed": 1.0, "segments": [
            {"src_in_f": 0, "src_out_f": total, "out_in_f": 0, "out_out_f": total}]})

    def test_a_choice_never_follows_a_sentence_whose_amount_changed(self):
        for one, two in (("$50", "50%"), ("-5", "5"), ("$4.50", "$450"), ("£40", "$40"), ("-\u00a340", "\u00a340")):
            with self.subTest(one=one, two=two):
                self.say(f"Three big wins today We saved {one} today Please sign up now")
                self.invoke()
                self.claude_picked(1, "[keep]", layout="full", scene=self.SIGN)
                self.say(f"Three big wins today We saved {two} today Please sign up now")
                doc, said = self.invoke()
                self.assertIsNone(doc["beats"][1]["scene"], said)
                self.assertNotIn("b_002", doc["notes"], said)
                self.assertIn("Couldn't keep your", said)

    def test_punctuation_case_and_quotes_still_match(self):
        self.say("Three big wins today We saved $1,000 \u2019til 9-5. Please sign up now")
        self.invoke()
        self.claude_picked(1, "[keep]", layout="full", scene=self.SIGN)
        self.say('three BIG wins, today... \u201cWe saved $1000 \'til 95\u201d Please sign up now!')
        doc, said = self.invoke()
        self.assertEqual(doc["beats"][1]["scene"], self.SIGN, said)

    def photo(self, i=1, **clip):
        """A sent photo on beat i, as long as the line."""
        doc = json.loads(self.out.read_text(encoding="utf-8"))
        beat = doc["beats"][i]
        broll = dict({"src": "broll/ingested/own.mp4", "in": 0, "out": beat["end_f"] - beat["start_f"],
                      "fit": "cover", "ledger_id": "f01"}, **clip)
        return self.claude_picked(i, "[keep]", layout="full", broll=broll)["beats"][i]

    def clip_has(self, frames):
        (self.reel / "broll").mkdir(exist_ok=True)
        put(self.reel / "broll/clips.json", {"fps": 30, "clips": [{"ledger_id": "f01", "frames": frames}]})

    def test_a_trimmed_pause_keeps_the_picture_at_the_new_length(self):
        was = self.photo()
        self.say(" ".join(self.words), gap=(8, -0.5))
        doc, said = self.invoke()
        beat = doc["beats"][1]
        n = beat["end_f"] - beat["start_f"]
        self.assertLess(n, was["end_f"] - was["start_f"])
        self.assertEqual(beat["broll"], dict(was["broll"], out=n), said)
        self.assertNotIn("Couldn't keep", said)
        self.assertEqual(doc["proposed"]["b_002"]["pick"]["broll"], beat["broll"])   # still Claude's, not "changed"

    def test_a_longer_line_holds_the_picture_when_the_clip_has_the_frames(self):
        for frames, start, want_in in ((300, 6, 6), (81, 6, 6), (75, 6, 0)):   # room, a tight fit, started earlier
            with self.subTest(frames=frames):
                self.say("Three big wins today We grew forty percent Please sign up now")
                self.invoke()
                self.clip_has(frames)
                self.photo(**{"in": start, "out": start + 60})
                self.say(" ".join(self.words), gap=(8, 0.5))
                doc, said = self.invoke()
                beat = doc["beats"][1]
                n = beat["end_f"] - beat["start_f"]
                self.assertEqual(n, 75)
                got = beat["broll"]
                self.assertIsNotNone(got, said)
                self.assertEqual(got["out"] - got["in"], n, got)
                self.assertLessEqual(got["out"], frames, got)
                self.assertEqual(got["in"], min(want_in, frames - n), got)
        self.invoke()
        self.clip_has(70)   # too short for a 75 frame line
        self.say("Three big wins today We grew forty percent Please sign up now")
        self.invoke()
        self.photo()
        self.say(" ".join(self.words), gap=(8, 0.5))
        doc, said = self.invoke()
        self.assertIsNone(doc["beats"][1]["broll"])
        self.assertIn("B-roll", said)

    def test_a_set_aside_proof_idea_still_keeps_ai_pictures_off_its_line(self):
        sys.path.insert(0, str(SCRIPT.parent))
        import compose
        for need, where in (("review", "line-jobs"), ("before-after", "auto-pick")):
            with self.subTest(need=need, where=where):
                self.say("Three big wins today She said it changed everything Please sign up now")
                for name in ("line-jobs.json", "auto-pick.json"):
                    (self.reel / "work" / name).unlink(missing_ok=True)
                self.plan["beats"] = [{"w0": 0, "w1": 3, "layout": "full"}, {"w0": 4, "w1": 8, "layout": "full"},
                                      {"w0": 9, "w1": 12, "layout": "full"}]
                self.invoke()
                if where == "line-jobs":
                    put(self.reel / "work/line-jobs.json", {"b_002": {"need": need, "picture": "her note"}})
                else:
                    put(self.reel / "work/auto-pick.json", {"beats": [{"beat_id": "b_002", "need": need}]})
                self.say("Three big wins today She said it changed her whole week Please sign up now")
                self.plan["beats"] = [{"w0": 0, "w1": 3, "layout": "full"}, {"w0": 4, "w1": 10, "layout": "full"},
                                      {"w0": 11, "w1": 13, "layout": "full"}]
                _, said = self.invoke()
                needs = compose.planned_needs(self.reel)
                self.assertEqual({k: v for k, v in needs.items() if v and not k.startswith("old:")}, {"b_002": need}, said)
                self.invoke()   # and it stays through another build
                self.assertEqual(compose.planned_needs(self.reel).get("b_002"), need)

    def test_a_hidden_detail_saved_after_the_send_stops_the_build(self):
        sys.path.insert(0, str(SCRIPT.parent))
        import compose
        self.say(" ".join(self.words))
        doc, _ = self.invoke()
        doc["sent_at"] = "2026-12-30T10:00:00Z"
        box = {"x": .1, "y": .2, "w": .3, "h": .1, "kind": "blur"}
        send, draft = self.reel / "beat-map-selection.json", self.reel / builder.OUT_NAME
        (self.reel / "work/renders").mkdir(exist_ok=True)
        (self.reel / "work/renders/master-100x.mp4").write_bytes(b"x")

        def built(sent, now):
            put(send, dict(doc, broll_masks=sent))
            put(draft, dict(doc, broll_masks=now))
            try:
                compose.load_inputs(self.reel)
            except compose.Stop as e:
                return " ".join(e.lines)
            return ""

        for sent, now in (({}, {"f01": [box]}), ({"f01": [box]}, {"f01": [box, dict(box, y=.6)]}),
                          ({"f01": [box]}, {"f01": [dict(box, w=.5)]})):
            self.assertIn("Press Send again", built(sent, now), now)
        for sent, now in (({"f01": [box]}, {"f01": [box]}), ({"f01": [box]}, {}), ({}, {"f01": []})):
            self.assertEqual(built(sent, now), "", now)
        draft.write_bytes(b"{broken")
        compose.load_inputs(self.reel)   # a draft that can't be read never blocks what they sent

if __name__ == "__main__":
    unittest.main(verbosity=2)
