#!/usr/bin/env python3
"""Nightly graph job: one graphify graph per spoke, under the login guard.

    python3 graph_job.py [--config PATH] [--spoke NAME]

For each spoke in config.spokes (skip one with "graph": false):
  1. Stage only Markdown from <root>/spokes/<spoke> (sync's active copies), preserving relative paths, each as
     its own text (graph_text: no tags / tag_candidates keys, no leading [term-id] labels);
     a note whose staged path would pass MAX_STAGED characters (Windows' 260 limit) is staged under a short
     name and graph.json gets its real path back before publishing, and one that still cannot be staged is
     left out and named (never the whole build). Empty spokes skip successfully and keep their old graph.
     Run graphify extract <staged notes> --backend <graph.backend> --out /var/lib/fewzhun-box-graph/<spoke>
     then graphify cluster-only <work> --no-label (extract writes graph.json only; cluster-only writes
     graph.html; --no-label = no second round of model calls).
     The work dir is persistent: graphify keeps its semantic cache and manifest in <work>/graphify-out/,
     so a rerun over unchanged notes makes no model calls (status records llm_calls per spoke).
  2. graphify's `claude` is claude_guard.py's shim (first on PATH): every model call passes the guard and
     runs with no tools / no MCP / the configured model. On a server the whole run is capped at
     claude.max_run_minutes and its process group is killed on timeout. A local build (claude.local) has no
     time cap: it is stopped (its whole process tree) only when graphify reads no new note for
     graph.stuck_minutes, run again from graphify's cache up to graph.stuck_retries times, and then reported
     as stuck (status `stuck: true`), so the person decides whether to run it again.
  3. The new graph.json must parse and hold >= graph.min_nodes nodes (never empty), and graph.html must
     exist. Only then are both copied to a temp dir beside <root>/graphs/<spoke>/ and moved in with
     os.replace (atomic per file). On any failure the published graph stays as it was and the work dir's
     graph/manifest are put back, so the next run starts from the last good graph (the cache is kept).
  4. <root>/status/graph.json records every spoke; any failed spoke exits non-zero (alert unit fires).
graphify is <code_root>/venv/bin/graphify (the pin), or a newer one `fewzhun graph update` tested and recorded
in <code_root>/graphify/graphify.json; a run where that one fails switches the record back to its fallback, and
rejects that version only when graphify itself failed (status graphify_fault: it exited non-zero or made a bad
graph, and no model call failed in the run; claude_guard's shim records each failed call in <work>/.calls.failed).
A local install runs this same job (cli/fewzhun.mjs graph build) with a config it writes: root = the
workspace's data folder, graph.spokes_dir = its mirror of the spoke's shown notes, graph.work_root and
graph.shim_dir in the per-user data folder, and claude.local = true (claude_guard.py).
"""
import argparse, hashlib, json, os, re, shutil, sys, tempfile, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import boxlib, claude_guard  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
WORK_ROOT = "/var/lib/fewzhun-box-graph"
SHIM_DIR = os.path.join(HERE, "shim")
STATE_FILES = ("graph.json", "manifest.json", ".graphify_analysis.json", ".graphify_labels.json",
               ".graphify_labels.json.sig", "graph.html", "GRAPH_REPORT.md")
PUBLISH = ("graph.json", "graph.html")
# Windows' path limit is 260 characters (LongPathsEnabled is 0 on most PCs); kept under it with room to spare.
MAX_STAGED = 240


def error_line(output):
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    errors = [line for line in lines if re.search(r"guard:|error|failed|refused|exception", line, re.I)]
    return (errors or lines or ["no error output"])[-1]


def _long(path):
    r"""Windows: the \\?\ form of the path, which has no 260-character limit, so finding and reading a note
    never depends on how deep it sits. Elsewhere the path unchanged."""
    if os.name != "nt":
        return path
    path = os.path.abspath(path)
    if path.startswith("\\\\?\\"):
        return path
    return "\\\\?\\UNC\\" + path[2:] if path.startswith("\\\\") else "\\\\?\\" + path


def markdown_files(src):
    """Spokes contain sync's active notes plus engine files; only notes reach graphify."""
    notes = []
    src = _long(src)
    for base, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if not d.startswith(".") and not os.path.islink(os.path.join(base, d))]
        for name in files:
            if not name.startswith(".") and name.lower().endswith(".md") and not os.path.islink(os.path.join(base, name)):
                notes.append(os.path.relpath(os.path.join(base, name), src))
    return notes


# What graphify reads is the note's own text: the tags and tag_candidates frontmatter keys and the leading
# [term-id] labels (core/terms.mjs LEAD_RX + LABELS_RX) come out, so the label step's vocabulary never becomes
# graph nodes (0.2.3 A2.a: labelled graphs had more vague links). The rest of the frontmatter stays (related: links).
_FM_DROP = re.compile(r"(?:tags|tag_candidates)\s*:")
_LABELS = re.compile(r"^(\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?)(?:\[[a-z0-9][a-z0-9_-]*\](?=\s|\[|$)\s*)+")


def graph_text(text):
    lines = text.splitlines(keepends=True)
    out, i = [], 0
    if lines and lines[0].rstrip("\r\n") == "---":
        end = next((k for k in range(1, len(lines)) if lines[k].rstrip("\r\n") == "---"), None)
        if end is not None:
            out.append(lines[0])
            k = 1
            while k < end:
                if _FM_DROP.match(lines[k]):
                    k += 1
                    while k < end and (lines[k][:1] in (" ", "\t") or lines[k].startswith("-")):
                        k += 1      # the key's list on the lines below it
                    continue
                out.append(lines[k])
                k += 1
            i = end
    fence = False
    for line in lines[i:]:
        if re.match(r"\s*(```|~~~)", line):
            fence = not fence
        elif not fence:
            m = _LABELS.match(line)
            if m and line[m.end():].strip():
                line = m.group(1) + line[m.end():]
        out.append(line)
    return "".join(out)


def _record_dir(cfg):
    return os.path.join(cfg["code_root"], "graphify")


def _record(cfg):
    """<code_root>/graphify/graphify.json: which graphify runs (`fewzhun graph update` writes it; core/walk.mjs)."""
    try:
        with open(os.path.join(_record_dir(cfg), "graphify.json"), encoding="utf-8") as f:
            rec = json.load(f)
        return rec if isinstance(rec, dict) else {}
    except (OSError, ValueError):
        return {}


def _newer(a, b):
    try:
        x, y = tuple(int(v) for v in str(a).split(".")), tuple(int(v) for v in str(b).split("."))
    except ValueError:
        return False
    return len(x) == len(y) == 3 and x > y


def active_graphify(cfg):
    """(version, command) of a newer graphify that passed `fewzhun graph update`'s test and is still
    installed, or None: then the pinned <code_root>/venv runs (never a downgrade to the pin)."""
    a = _record(cfg).get("active") or {}
    exe = os.path.join(str(a.get("venv") or ""), "bin", "graphify")
    if a.get("venv") and _newer(a.get("version"), cfg["graph"]["graphify_version"]) and os.path.exists(exe):
        return a["version"], exe
    return None


def switch_back(cfg, version, reject=True):
    """A run failed on the active graphify `version`: back to its fallback, and its venv is deleted (only one
    `graph update` made). reject (graphify's own failure): never that version again. Returns the version now in
    use, or None when `version` was not the active one or the record could not be written."""
    rec = _record(cfg)
    act = rec.get("active") or {}
    if act.get("version") != version:
        return None
    fb = rec.get("fallback")
    rec.update(active=fb, fallback=None)
    if reject:
        rec["rejected"] = sorted(set(rec.get("rejected") or []) | {version})
    try:
        boxlib.write_atomic(os.path.join(_record_dir(cfg), "graphify.json"), json.dumps(rec, indent=2) + "\n", 0o644)
    except OSError:
        return None
    venv = str(act.get("venv") or "")
    if venv and os.path.dirname(os.path.abspath(venv)) == os.path.abspath(os.path.join(_record_dir(cfg), "venvs")):
        shutil.rmtree(venv, ignore_errors=True)
    return (fb or {}).get("version") or cfg["graph"]["graphify_version"]


def graphify_cmd(cfg):
    g = cfg["graph"].get("graphify")
    if g:
        return list(g) if isinstance(g, list) else [g]
    act = active_graphify(cfg)
    return [act[1] if act else os.path.join(cfg["code_root"], "venv", "bin", "graphify")]


def graphify_env(cfg, shim_dir, home, calls):
    """Explicit env: shim first on PATH, no API keys, no GRAPHIFY_OUT, the job's config for the shim."""
    timeout_s = int(float(cfg["claude"]["max_run_minutes"]) * 60)
    env = boxlib.child_env(HOME=home, FEWZHUN_BOX_CONFIG=cfg["_path"], FEWZHUN_BOX_CALLS=calls,
                           GRAPHIFY_API_TIMEOUT=str(timeout_s), PYTHONDONTWRITEBYTECODE="1")
    env["PATH"] = shim_dir + os.pathsep + env["PATH"]
    if os.name == "nt":
        env["PATHEXT"] = os.environ.get("PATHEXT", ".COM;.EXE;.BAT;.CMD")
        env["USERPROFILE"] = home
    return env


def _node_count(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        nodes = data.get("nodes")
        return len(nodes) if isinstance(nodes, list) else None
    except (OSError, ValueError, AttributeError):
        return None


def _cached(out):
    """How many results graphify has cached (one per note read): what a stopped run keeps."""
    return sum(1 for _, _, names in os.walk(os.path.join(out, "cache")) for n in names
               if re.fullmatch(r"[0-9a-f]{64}\.json", n))


def real_paths(out, short):
    """graph.json with each note staged under a short name put back to its real path (walk.mjs and the
    viewer match nodes by it), whatever folder graphify wrote in front of it."""
    with open(os.path.join(out, "graph.json"), encoding="utf-8") as f:
        g = json.load(f)
    for key in ("nodes", "links", "edges", "hyperedges"):
        for item in g.get(key) or []:
            s = item.get("source_file") if isinstance(item, dict) else None
            if isinstance(s, str):
                s = s.replace("\\", "/")
                tail = "/".join(s.split("/")[-2:])
                if tail in short:
                    item["source_file"] = s[:len(s) - len(tail)] + short[tail]
    return g


def _snapshot(out, keep):
    shutil.rmtree(keep, ignore_errors=True)
    os.makedirs(keep)
    for name in STATE_FILES:
        if os.path.exists(os.path.join(out, name)):
            shutil.copy2(os.path.join(out, name), os.path.join(keep, name))


def _restore(out, keep):
    for name in STATE_FILES:
        src, dst = os.path.join(keep, name), os.path.join(out, name)
        if os.path.exists(src):
            shutil.copy2(src, dst)
        elif os.path.exists(dst):
            os.remove(dst)


def publish(cfg, spoke, out, graph=None):
    """Copy graph.json (or write `graph`, the parsed one with real paths) + graph.html beside the target,
    then os.replace each into graphs/<spoke>/."""
    graphs = boxlib.p(cfg, "graphs")
    dest = os.path.join(graphs, spoke)
    os.makedirs(dest, mode=0o750, exist_ok=True)
    if os.name == "posix":
        os.chown(dest, -1, os.stat(graphs).st_gid)
    tmp = tempfile.mkdtemp(prefix=f".tmp-{spoke}-", dir=graphs)
    try:
        for name in PUBLISH:
            if name == "graph.json" and graph is not None:
                with open(os.path.join(tmp, name), "w", encoding="utf-8") as f:
                    json.dump(graph, f, ensure_ascii=False)
            else:
                shutil.copyfile(os.path.join(out, name), os.path.join(tmp, name))
            os.chmod(os.path.join(tmp, name), 0o640)
            if os.name == "posix":
                os.chown(os.path.join(tmp, name), -1, os.stat(graphs).st_gid)
        for name in PUBLISH:
            os.replace(os.path.join(tmp, name), os.path.join(dest, name))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def spoke_dir(cfg, spoke):
    return os.path.join(cfg["graph"].get("spokes_dir") or boxlib.p(cfg, "spokes"), spoke)


def run_spoke(cfg, spoke, deadline):
    src = spoke_dir(cfg, spoke)
    work_root = cfg["graph"].get("work_root") or WORK_ROOT
    work = os.path.join(work_root, spoke)
    out = os.path.join(work, "graphify-out")
    keep = os.path.join(work, ".last-good")
    home = os.path.join(work, ".home")
    calls = os.path.join(work, ".calls")
    if not os.path.isdir(src):
        return {"ok": False, "reason": f"spoke folder missing: spokes/{spoke}", "llm_calls": 0}
    notes = markdown_files(src)
    if not notes:
        return {"ok": True, "skipped": True, "reason": "spoke has no notes yet; graph skipped", "llm_calls": 0}
    # A stable input path preserves graphify's per-file cache keys across runs.
    staged = os.path.join(work, "notes")
    for d in (work_root, work, out, home):
        os.makedirs(d, mode=0o700, exist_ok=True)
    open(calls, "w").close()
    open(calls + ".failed", "w").close()
    _snapshot(out, keep)
    env = graphify_env(cfg, cfg["graph"].get("shim_dir") or SHIM_DIR, home, calls)
    g = graphify_cmd(cfg)
    res = {"ok": False}
    fault = False   # graphify's own failure: it exited non-zero (not stopped) or made a bad graph
    said, short = [], {}   # plain lines for the person; short staged name -> the note's real path

    def say(line):
        said.append(line)
        print(f"{spoke}: {line}", flush=True)

    try:
        shutil.rmtree(staged, ignore_errors=True)
        for rel in notes:
            name = rel
            if len(os.path.abspath(os.path.join(staged, rel))) > MAX_STAGED:
                name = os.path.join(hashlib.sha256(rel.replace(os.sep, "/").encode("utf-8")).hexdigest()[:12],
                                    os.path.basename(rel))
            dst = os.path.join(staged, name)
            try:
                if len(os.path.abspath(dst)) > MAX_STAGED:
                    raise OSError("its file name is too long for this computer's path limit")
                os.makedirs(os.path.dirname(dst), mode=0o700, exist_ok=True)
                with open(_long(os.path.join(src, rel)), encoding="utf-8", errors="surrogateescape", newline="") as f:
                    text = graph_text(f.read())
                with open(dst, "w", encoding="utf-8", errors="surrogateescape", newline="") as f:
                    f.write(text)
            except OSError as e:
                say(f"Left out of the graph: {rel.replace(os.sep, '/')} ({e.strerror or e}).")
                continue
            if name != rel:
                short[name.replace(os.sep, "/")] = rel.replace(os.sep, "/")
        if len(said) == len(notes):
            raise OSError("no note could be copied into the graph work folder")
        local, mins = cfg["claude"].get("local"), cfg["graph"]["stuck_minutes"]
        retries = int(cfg["graph"]["stuck_retries"])
        for argv in (g + ["extract", staged, "--backend", cfg["graph"]["backend"], "--out", work],
                     g + ["cluster-only", work, "--no-label"]):
            if local:
                # No time cap: stopped only after graph.stuck_minutes with no new note read, then run again
                # from graphify's cache (nothing read is sent again) up to graph.stuck_retries times.
                for k in range(retries + 1):
                    rc, tail, timed_out = claude_guard.run_guarded(argv, env, work, None, lambda: _cached(out),
                                                                   float(mins) * 60)
                    if not timed_out or k == retries:
                        break
                    say(f"graphify read no new note for {mins} minute(s) ({_cached(out)} read so far), so it was "
                        f"stopped; trying again from where it stopped ({k + 1} of {retries}).")
                if timed_out:
                    last = next((x.strip() for x in reversed(tail.splitlines()) if x.strip()), "")
                    res.update(stuck=True, notes_read=_cached(out), reason=(
                        f"stuck: graphify read no new note for {mins} minute(s) while "
                        + ("reading the notes" if argv[len(g)] == "extract" else "drawing the graph")
                        + (f", {retries + 1} times in a row" if retries else "")
                        + f"; the {_cached(out)} note(s) read so far are kept and the next build goes on from them"
                        + (f" (graphify's last line: {last[:200]})" if last else "")))
                    break
            else:
                left = deadline - time.time()
                if left <= 0:
                    res["reason"] = f"time cap of {cfg['claude']['max_run_minutes']} min reached"
                    break
                rc, tail, timed_out = claude_guard.run_guarded(argv, env, work, left)
            if timed_out or rc != 0:
                fault = not timed_out
                res["reason"] = (f"graphify {argv[len(g)]} " + ("killed at the time cap" if timed_out else f"exited {rc}")
                                 + f" (exit {rc}): " + error_line(tail))
                break
        else:
            n = _node_count(os.path.join(out, "graph.json"))
            html = os.path.join(out, "graph.html")
            floor = max(1, int(cfg["graph"].get("min_nodes") or 1))
            if n is None:
                res["reason"] = "graph.json missing or unreadable after the run"
            elif n < floor:
                res["reason"] = f"new graph has {n} nodes (< floor {floor}); kept the old graph"
            elif not (os.path.exists(html) and os.path.getsize(html)):
                res["reason"] = "graph.html missing or empty after cluster-only"
            else:
                publish(cfg, spoke, out, real_paths(out, short) if short else None)
                res = {"ok": True, "nodes": n}
            fault = not res["ok"]
    except Exception as e:
        res["reason"] = f"{type(e).__name__}: {e}"[:500]
    finally:
        shutil.rmtree(staged, ignore_errors=True)
    if not res["ok"]:
        _restore(out, keep)
        if fault and not os.path.getsize(calls + ".failed"):
            res["graphify_fault"] = True
    with open(calls, encoding="utf-8") as f:
        res["llm_calls"] = sum(1 for _ in f)
    if said:
        res["messages"] = said
    return res


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--config")
    ap.add_argument("--spoke")
    a = ap.parse_args(argv)
    try:
        cfg = boxlib.load_config(a.config)
    except (OSError, ValueError, TypeError) as e:
        print(f"graph config: {e} (exit 2)", file=sys.stderr)
        return 2
    if not cfg["graph"].get("enabled"):
        print("graph disabled in config; nothing to do")
        return 0
    spokes = [s for s, v in (cfg.get("spokes") or {}).items() if (v or {}).get("graph", True)]
    if a.spoke:
        if a.spoke not in spokes:
            sys.exit(f"unknown or graph-disabled spoke: {a.spoke}")
        spokes = [a.spoke]
    # Empty spokes need no model login and must still report a successful skip.
    if any(not os.path.isdir(spoke_dir(cfg, s)) or markdown_files(spoke_dir(cfg, s)) for s in spokes):
        try:
            claude_guard.wait_ready(cfg, "graph")          # writes status/graph.json itself on refusal
        except claude_guard.GuardRefused as e:
            print(f"{e} (exit {e.exit_code})", file=sys.stderr)
            return e.exit_code
    cap = float(cfg["claude"]["max_run_minutes"]) * 60
    active = None if cfg["graph"].get("graphify") else active_graphify(cfg)
    results = {}
    for s in spokes:
        results[s] = run_spoke(cfg, s, time.time() + cap)
        if results[s].get("skipped"):
            print(f"{s}: {results[s]['reason']}")
            continue
        print(f"{s}: " + ("ok, %d nodes" % results[s]["nodes"] if results[s]["ok"] else "FAILED: " + results[s]["reason"])
              + f" (model calls: {results[s]['llm_calls']})")
    bad = [s for s, r in results.items() if not r["ok"]]
    reason = "; ".join(f"{s}: {results[s]['reason'][:200]}" for s in bad) or None
    # graphify ran and failed on a newer version `graph update` switched to: the next run uses its fallback.
    # Only graphify's own failure rejects that version; a failed model call or a stop switches back for now.
    if active and any(not results[s]["reason"].startswith("spoke folder missing") for s in bad):
        reject = any(results[s].get("graphify_fault") for s in bad)
        back = switch_back(cfg, active[0], reject)
        if back:
            reason += (f"; graphify {active[0]} failed, so the next run uses graphify {back}" if reject else
                       f"; the run on graphify {active[0]} failed, not graphify itself, so the next run uses graphify {back}"
                       f" and a later graph update may try {active[0]} again")
            print(f"graphify {active[0]} " + ("failed" if reject else "run failed (not graphify)")
                  + f"; switched back to graphify {back}", file=sys.stderr)
    boxlib.write_status(cfg, "graph", not bad, reason=reason, spokes=results)
    return 1 if bad else 0


if __name__ == "__main__":
    os.umask(0o027)
    sys.exit(main())
