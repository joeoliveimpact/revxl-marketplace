"""Set up the Sound Board for one picture-locked reel.

  new_board.py --reel <reel> [--video <locked.mp4>] [--cues cues.json] [--stops stops.json] [--bed <bed file>]

Copies the sound library into the reel folder (sfx/ and beds/, so the board can play them), measures every sound,
computes the waveforms, and writes the board's config.json, waveforms.json and sfx_measured.json into
<paths.videos>/<reel>/. The board loads them from /videos/<reel>/<file>.
Open it inside the editor hub: /editor/hub/?reel=<reel>&board=sound-board&view=full

Everything measured comes from the files themselves: durations and peaks are probed, because sound libraries are
not level matched and written tables go stale.
  --video   default: the newest current motion preview, else config picture_url, else work/renders/master-*.mp4. A video outside the reel folder is copied to
            media/locked.mp4 (the board can only play files inside the reel folder).
  --sfx / --beds   default: the workspace library, <paths.editor>/sound/ and <paths.editor>/sound/beds/.
            The client's own music library, <paths.editor>/music/ (music_pick.py), is added to the beds as well
            (a name that is in both is refused). Each bed row carries its catalogue entry (title, mood, origin,
            licence_ok, rights_confirmed) and suggest_entry_s: the TRACK position (s into the song) where its
            strongest section starts, for offset_s (never entry_s, the reel time the bed comes in).
  --cues    proposed cues: [{id, beat, short, why, time, candidates:[files]}] (propose more than should ship).
            Optional per cue: len (seconds the sound plays, from its file start: the animation's length, so it stops
            with it; never shorter than the hit), fade (default 0.12 with a len), start_on_mark (true: the file starts
            at time instead of landing its peak there; typing and other running sounds).
  --stops   proposed music stops: [{start_s, end_s, label}].
  --bed     a music bed to preset (a file name in the beds folder), at --bed-gain dB.
speech_spans (where the voice speaks, in the cut's time) comes from work/cut/tx-cut.json when the cut was transcribed.
voice_lufs is the picture's sound measured as bake.py measures voice.wav: the music level is set against it.
Each bed row's play_lufs is its loudness from suggest_entry_s for the reel's length (bake.py measures the bed the same way).
Each bed row's grid is its beat grid (music_fit.bed_grid, TRACK seconds), null when it has no steady beat; each library
row's peak_s is where its hit lands (measure_sfx), so the board can start the file that much before a cue's time.
A library row's name (optional, from <paths.editor>/sound/library-index.json) is the plain name the board shows.
"""
import argparse, json, math, shutil, subprocess, sys
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from _media import decode, loudness, probe, find_picture, cut_picture, ffmpeg, workspace, write_json, write_wav, rt  # noqa: E402
from level_sfx import peak_dbfs  # noqa: E402
import measure_sfx, make_waveforms, music_fit, music_pick  # noqa: E402
from prefill_cues import never_use, never_used  # noqa: E402
from sound_picture import picture_label  # noqa: E402


def copy_sounds(src, dst):
    n = 0
    dst.mkdir(parents=True, exist_ok=True)
    if src and Path(src).is_dir():
        for f in sorted(Path(src).iterdir()):
            if f.is_file() and f.suffix.lower() in measure_sfx.SOUND_EXT:
                shutil.copy2(f, dst / f.name)
                n += 1
    return n


def load_list(path):
    return json.loads(Path(path).read_text(encoding="utf-8")) if path else []


def stamp_proposed(reel):
    """The board saves each cue's proposed time beside the user's, and the moment in the recording it lands on. A save
    from a released board has neither, and only the config about to be replaced knows them: write in the proposed
    times and that board's cut, so a moved cue takes its new time, a nudge survives and a re-cut can't rename a sound
    back in."""
    path = reel / "sound-board.state.json"
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
        was = json.loads((reel / "config.json").read_text(encoding="utf-8"))
        old = was["cues"]
        rows = [(c.get("id") or "cue%d" % i, c.get("beat"), c["time"]) for i, c in enumerate(old)]
        missing = [c for c in state["cues"] if not c.get("user") and "proposed" not in c]
        for c in missing:                                      # matched as the board matches: id and beat, else beat
            hit = next((r for r in rows if r[:2] == (c.get("id"), c.get("beat"))), None) \
                or next((r for r in rows if r[1] == c.get("beat")), None)
            if hit:
                rows.remove(hit)
                c["proposed"] = hit[2]
        cut = (was.get("voice_cut") or {}).get("cut")
        stamp = bool(cut) and "cut" not in state and not any(c.get("src") for c in state["cues"])
        if stamp:
            state["cut"] = cut
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return                                                 # no save, no old board, or one that can't be read
    if missing or stamp:
        write_json(path, state)


def main(argv=None):
    from win_encoding import ensure_utf8_output
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="Set up the Sound Board for a reel.")
    ap.add_argument("--reel", required=True)
    ap.add_argument("--video", help="the picture-locked video")
    ap.add_argument("--sfx", help="folder of sound effects")
    ap.add_argument("--beds", help="folder of music beds")
    ap.add_argument("--name", default="Sound board", help="the name shown in the title and heading")
    ap.add_argument("--key", help="short project key that keeps two boards' browser storage apart (default: the reel)")
    ap.add_argument("--cues", help="JSON file: proposed cues")
    ap.add_argument("--stops", help="JSON file: proposed music stops [{start_s, end_s, label}]")
    ap.add_argument("--bed", help="a music bed to preset (file name in the beds folder)")
    ap.add_argument("--bed-gain", type=float, default=None, help="the preset bed's level, dB")
    ap.add_argument("--blurb", default="")
    a = ap.parse_args(argv)
    editor_dir, videos_dir = workspace()
    reel = videos_dir / a.reel
    if a.bed_gain is None:
        sys.path.insert(0, str(HERE.parents[1] / "_shared"))
        import saved_style
        gain = saved_style._get(saved_style.load(reel), "music.bed_gain_db")
        a.bed_gain = gain if saved_style._valid(gain, "number") else -18.0

    if not reel.is_dir():
        print("There is no reel folder named %s." % a.reel)
        return 2
    video = find_picture(reel, a.video)
    if not video or not video.is_file():
        print("Couldn't find the picture-locked video. Pass --video with it.")
        return 2
    try:
        rel = video.resolve().relative_to(reel.resolve()).as_posix()
    except ValueError:
        (reel / "media").mkdir(exist_ok=True)
        shutil.copy2(video, reel / "media" / "locked.mp4")
        rel = "media/locked.mp4"
    info = probe(reel / rel)
    dur = round(info["dur"], 3)
    print("Picture: %.3f s at %.3f fps" % (dur, info["fps"]))

    lib = editor_dir / "sound"
    n_sfx = copy_sounds(a.sfx or lib, reel / "sfx")
    pack_beds, music = Path(a.beds or lib / "beds"), editor_dir / "music"
    clash = sorted({f.name for f in music.glob("*")} & {f.name for f in pack_beds.glob("*")} if music.is_dir() else [])
    clash = [c for c in clash if c.lower().endswith(measure_sfx.SOUND_EXT)]
    if clash:
        print("The music library and the starter pack both have a track named %s. Rename the one in the music "
              "folder and run this again." % clash[0])
        return 1
    n_bed = copy_sounds(pack_beds, reel / "beds") + copy_sounds(music, reel / "beds")
    print("Copied %d sound effects and %d music beds." % (n_sfx, n_bed))
    if n_sfx == 0:
        print("No sound effects yet, so the board has nothing to pick from (the mix can still ship voice only).")

    m = measure_sfx.measure_dir(reel)
    make_waveforms.make(reel, reel / rel)
    library, beds = m["hits"], m["beds"]
    try:                                                    # a plain name the library index may carry
        named = json.loads((lib / "library-index.json").read_text(encoding="utf-8"))["files"]
        for row in library:
            name = (named.get(row["file"]) or {}).get("name")
            if name:
                row["name"] = name
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass                                                 # no index: the board names a sound from its file
    for b in beds:
        row = music_pick.lookup(editor_dir, b["file"])
        row.setdefault("origin", "own" if (music / b["file"]).is_file() else "pack")
        b.update(title=row.get("title") or Path(b["file"]).stem, mood=row.get("mood"), origin=row["origin"],
                 licence_ok=not music_pick.gaps(row), rights_confirmed=row.get("rights_confirmed") is True,
                 suggest_entry_s=music_fit.suggest_entry(decode(reel / "beds" / b["file"], 8000), 8000, dur))
        pl = music_fit.bed_loudness(reel / "beds" / b["file"], b["suggest_entry_s"],
                                    min(dur, (b["duration"] or 0) - b["suggest_entry_s"]))[0]
        b["play_lufs"] = round(pl, 2) if math.isfinite(pl) else None    # what the board sets the level against
        b["grid"] = music_fit.bed_grid(reel, b["file"])                   # null: the board's beat-sync is off for it

    cues = load_list(a.cues)
    never = never_use(editor_dir)
    for c in cues:
        c.setdefault("candidates", [])
        banned = [x for x in c["candidates"] if never_used(x, never)]
        if banned:
            print("Cue %s: left out %s (on the never-use list)." % (c.get("id", "?"), ", ".join(banned)))
            c["candidates"] = [x for x in c["candidates"] if x not in banned]
        length, fade = c.get("len"), c.get("fade")
        if length is not None and not (0.05 <= length <= 30 and (fade is None or 0 <= fade < length)):
            print("Cue %s has a bad length or fade (len is seconds, 0.05 to 30, and longer than the fade)." % c.get("id", "?"))
            return 1
        for cand in c["candidates"]:
            if not any(x["file"] == cand for x in library):
                print("Cue %s names a sound that isn't in the library: %s" % (c.get("id", "?"), cand))
                return 1
        if not (0.0 <= c.get("time", -1) <= dur):
            print("Cue %s is outside the picture (%s s)." % (c.get("id", "?"), c.get("time")))
            return 1

    cfg = {"board_name": a.name, "project_key": a.key or a.reel, "blurb": a.blurb,
           "picture": video.name, "picture_url": rel, "picture_label": picture_label(video, explicit=bool(a.video)), "fps": round(info["fps"], 3), "dur": dur,
           "library": library, "beds": beds, "cues": cues}
    if a.stops:
        cfg["bed_stops"] = load_list(a.stops)
        for s in cfg["bed_stops"]:
            if not (0.0 <= s["start_s"] < s["end_s"] <= dur):
                print("A music stop is outside the picture: %s" % s)
                return 1
    if a.bed:
        if not any(b["file"] == a.bed for b in beds):
            print("The music bed %s isn't in the beds folder." % a.bed)
            return 1
        pre = next(b for b in beds if b["file"] == a.bed)
        cfg["bed_default"] = {"file": a.bed, "gain_db": a.bed_gain, "entry_s": 0, "exit_s": dur,
                              "offset_s": pre["suggest_entry_s"],
                              "fade_in_s": 0.5, "fade_out_s": 0.8, "duck_db": music_fit.DUCK_DB,
                              "carve": {"on": True, "strength": 0.8}}
    tmp = reel / "work" / "voice-lufs.tmp.wav"               # measured exactly as bake measures voice.wav
    voice = None
    try:
        try:                                                  # the cut's voice: what the mix uses, nothing baked in
            cut = cut_picture(reel, a.video)
            (reel / "media").mkdir(exist_ok=True)
            subprocess.run([ffmpeg(), "-v", "error", "-y", "-i", str(cut), "-vn", "-ac", "2", "-ar", "48000",
                            "-c:a", "pcm_s16le", str(reel / "media" / "board-voice.wav")], check=True,
                           capture_output=True)
            cfg["voice_url"] = "media/board-voice.wav"
            cfg["voice_cut"] = {"url": cut.relative_to(reel).as_posix(), "bytes": cut.stat().st_size}
            try:       # what rt.cut_fingerprint reads: a colour-only render changes the file's size, not this
                c = json.loads((reel / "work" / "cuts.json").read_text(encoding="utf-8"))
                cfg["voice_cut"]["cut"] = [c.get("fps"), c.get("speed", 1.0),
                                           [[s.get("take", 1), s.get("src_in_f"), s.get("src_out_f")] for s in c["segments"]]]
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                pass                                          # no cut list: the board goes by the file's size
        except (ValueError, OSError, KeyError, IndexError, RuntimeError, subprocess.SubprocessError) as e:
            if str(e) == rt.STALE_CUT:                        # never a board on the sound of the cut before
                print("Sound Board not built: %s." % e)
                return 1
            cut = reel / rel                                  # no usable cut master: the picture's own sound
        voice = decode(cut)
        cfg["voice_peak_dbfs"] = peak_dbfs(voice)
        write_wav(tmp, voice)
        v = loudness(tmp)[0]
        tmp.unlink()
    except RuntimeError:                                      # a picture with no sound: no voice to set music against
        v = float("nan")
    cfg["voice_lufs"] = v if math.isfinite(v) else None
    try:
        import carve
        # Preview uses the exact analysis at each stop of the strength slider.
        # The voice alone determines these curves; changing beds needs no new analysis.
        if voice is None:
            raise ValueError("No voice stem")
        samples = int(info["dur"] * 48000 + 0.5)
        voice = voice[:samples]
        if len(voice) < samples:
            import room_tone
            import numpy as np
            voice = np.vstack([voice, room_tone.fill(voice, samples - len(voice))])
        cfg["carve"] = {"profiles": {"%.2f" % (s / 100): carve.analyse(voice, 48000, s / 100)
                                     for s in range(25, 101, 5)}}
    except Exception:  # preview and bake both retain the dip when analysis is unavailable
        cfg["carve"] = None
        print("The music couldn't carve around the voice here, so it dips instead.")
    spans = music_fit.speech_spans(reel)
    if spans:
        cfg["speech_spans"] = spans
    stamp_proposed(reel)
    write_json(reel / "config.json", cfg)

    print("Sound Board ready: %d cues proposed, %d sound effects, %d music beds." % (len(cues), len(library), len(beds)))
    print("Open it inside the editor hub: /editor/hub/?reel=%s&board=sound-board&view=full" % quote(a.reel, safe=""))
    return 0


if __name__ == "__main__":
    from _media import guarded
    sys.exit(guarded(main))
