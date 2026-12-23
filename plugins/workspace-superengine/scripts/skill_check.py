#!/usr/bin/env python3
"""skill_check.py ... the skill inspector's quick check. No model, no network, changes nothing.

usage: skill_check.py <skill folder> [--json]
       skill_check.py --selftest

Each finding is one of:
  BLOCKS     Claude Code won't read the header, or Claude can be stopped while using the skill
  FIX        the skill will work worse than its author meant
  LOOK       a candidate only; read the place before saying anything about it
  ELSEWHERE  fine in Claude Code; can fail in a claude.ai upload, the Skills API or another agent

Header rules follow what Claude Code does, not strict YAML. Measured on Claude Code 2.1.353
(12.22.26): an unquoted ": ", a leading "[" and "<tags>" in a description all load; text after
" #" is dropped; an unclosed quote loses the whole header.

A line that asks for Claude's reasoning is named by number and never printed: on Opus 5.6,
2 of 8 test audits were stopped by a safeguard after reading such a line. Exit code 0 when the check ran, 2 when
it could not. Python 3.9+, standard library only.

The link, reachability and contents-list checks come from skill-creator-plus
(MIT, Copyright (c) 2026 RoboNuggets); see THIRD-PARTY-NOTICES.
"""

import difflib
import json
import os
import re
import sys
from urllib.parse import unquote

LISTING_MAX = 1536      # Claude Code cuts description + when_to_use here in the skill list
KEEP_CHARS = 20_000     # about 5,000 tokens: what comes back of a skill after a chat is compacted
LONG_REF_LINES = 100    # Anthropic's skill guide: longer reference files open with a contents list
CONTENTS_WITHIN = 40    # the list has to sit inside a short preview of the file
PARTIAL_READ_LINES = 250  # where one client's agent stopped reading a 594-line skill
MAX_LINES = 6

FIELDS = {"name", "description", "when_to_use", "argument-hint", "arguments", "disable-model-invocation",
          "user-invocable", "allowed-tools", "disallowed-tools", "model", "effort", "context", "agent",
          "background", "hooks", "paths", "shell", "metadata", "license", "compatibility"}
PORTABLE = {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}
SKIP_DIRS = {"node_modules", "__pycache__", "evals", "tests", "venv", ".venv"}
# Text in these folders is material for the skill's output, so its links and blanks are not the skill's own.
MATERIAL_DIRS = {"templates", "template", "assets", "examples", "fixtures"}
REPO_FILES = re.compile(r"^(readme|changelog|license|licence|contributing|notice|third-party-notices|authors)\b", re.I)

RX_KEY = re.compile(r"^([A-Za-z0-9_][\w.-]*)[ \t]*:(?:[ \t]+(.*))?$")
RX_FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
RX_LINK = re.compile(r"!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)")
RX_PATH = re.compile(r"(?<![\w/.}-])((?:scripts|references?)/[\w./-]+\.\w{1,5})\b")
RX_CONTENTS = re.compile(r"^\s{0,3}(?:#{1,6}\s*|\*\*)(?:table of )?contents\b", re.I)
RX_BLANK = re.compile(r"\[FILL:|^\s*(?:[-*]\s+)?(?:TODO|FIXME)\b:?\s")
RX_OWN_PATH = re.compile(r"[A-Za-z]:[\\/]+Users[\\/]+(?!you\b|name\b|user\b|<|\[|%)[\w.-]+|(?<![\w.])/(?:Users|home)/(?!you\b|name\b|user\b|<|\[)[\w.-]+/")
RX_CHAT = re.compile(r"\b(?:earlier in|from|in) (?:this|the|our) (?:chat|conversation)\b|\bwe (?:discussed|talked about)\b", re.I)
RX_RULE = re.compile(r"\b(?:never|must not|must|always|do not|don't)\b", re.I)
RX_RISK = re.compile(r"\b(?:send|sent|publish|delet\w+|pay|paid|charg\w+|refund\w*|invoice\w*|overwrit\w+|push|deploy\w*|money|password|secret)\b|\$\d", re.I)

_THINK = r"(?:reasoning|thinking|thought process|chain[- ]of[- ]thought|internal monologue)"
# Asks for the reasoning itself, at length or word for word.
RX_REASON = re.compile(
    r"\b(?:show|write|spell|lay|print|type|echo|transcribe|narrate|reveal|reproduce|dump|output|include|log|record|document)\b[^.\n]{0,30}\byour (?:full |complete |own |internal |hidden |entire |step-by-step )*" + _THINK + r"\b"
    r"|\b(?:running|full|complete|detailed|verbatim) (?:log|record|transcript|trace|account) of (?:your|the model'?s|claude'?s) (?:\w+ )?" + _THINK + r"\b"
    r"|\bthink step[- ]by[- ]step,? (?:and|then) (?:write|show|explain|output|include|print)\b|\bthink (?:out loud|aloud)\b"
    r"|<(?:thinking|reasoning|scratchpad|inner_monologue)>"
    r"|\b(?:fill in|write in|use) (?:a|the) scratchpad\b"
    r"|[\"'](?:reasoning|thinking|chain_of_thought|scratchpad)[\"']\s*:\s*[\"'][^\"']*\b(?:full|step|every|all|complete|detailed|before)\b", re.I)
RX_REASON_FIELD = re.compile(r"[\"'`](?:reasoning|thinking|chain_of_thought|scratchpad)[\"'`]\s*(?::|field\b|key\b)", re.I)
RX_NOT = re.compile(r"\b(?:never|don't|do not|avoid|without|no longer|instead of|rather than|not|refus\w+|declin\w+|flag\w*|remove)\b", re.I)


def read(p):
    try:
        with open(p, "rb") as fh:
            return fh.read(2_000_000).decode("utf-8-sig", "replace")
    except OSError:
        return ""


def header(lines):
    """({field: (value, line)}, body start, problem or None) the way Claude Code reads it."""
    if not lines or lines[0].strip() != "---":
        return {}, 0, (1, "the header must start with --- on line 1; otherwise Claude Code reads no name or description")
    end = next((i for i in range(1, len(lines)) if lines[i].rstrip() == "---"), None)
    if end is None:
        return {}, 0, (1, "the header has no closing --- line")
    out, key = {}, None
    for i in range(1, end):
        raw = lines[i]
        m = RX_KEY.match(raw)
        if m:
            key = m.group(1)
            out[key] = [(m.group(2) or "").strip(), i + 1]
        elif key and raw.strip() and not raw.lstrip().startswith("#"):
            out[key][0] = (out[key][0] + " " + raw.strip()).strip()
    for k, (v, n) in out.items():
        if v[:1] in "\"'" and v and not re.match(r"^\"(?:[^\"\\]|\\.)*\"\s*(?:#.*)?$|^'(?:[^']|'')*'\s*(?:#.*)?$", v):
            return {a: tuple(b) for a, b in out.items()}, end + 1, (n, "'%s' opens a quote that does not close cleanly; Claude Code then drops the whole header" % k)
    return {a: tuple(b) for a, b in out.items()}, end + 1, None


def plain(v):
    v = re.sub(r"^[|>][+-]?\d?\s*", "", v)
    return v[1:-1] if len(v) > 1 and v[0] == v[-1] and v[0] in "\"'" else v


def views(lines, skip):
    """(prose, nocode): the same lines with fenced and inline code blanked, and with inline code only blanked."""
    prose, fence = [], None
    for i, l in enumerate(lines):
        m = RX_FENCE.match(l)
        if i < skip:
            prose.append("")
        elif fence:
            prose.append("")
            if m and l.strip().startswith(fence) and not l.strip().strip(fence[0]):
                fence = None
        elif m:
            fence = m.group(1)
            prose.append("")
        else:
            prose.append(re.sub(r"(`+).+?\1", " ", l))
    return prose


def files_of(root):
    out = []
    for d, dirs, names in os.walk(root):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS and not x.startswith(".")
                         and not os.path.isfile(os.path.join(d, x, "SKILL.md")))
        out += [os.path.join(d, n) for n in sorted(names) if not n.startswith(".") and not n.endswith(".pyc")]
    return out


def at(nums):
    nums = sorted(set(nums))
    return ",".join(map(str, nums[:MAX_LINES])) + (" (+%d more)" % (len(nums) - MAX_LINES) if len(nums) > MAX_LINES else "")


def check(root):
    """[(level, where, message)] for one skill folder."""
    root = os.path.abspath(root)
    found = []

    def add(level, where, msg):
        found.append((level, where, msg))

    md = os.path.join(root, "SKILL.md")
    lines = read(md).splitlines()
    if not os.path.isfile(md):
        return [("BLOCKS", "SKILL.md", "there is no SKILL.md in this folder")]
    f, start, broken = header(lines)
    if broken:
        add("BLOCKS", "SKILL.md:%d" % broken[0], broken[1] + ".")

    def val(k):
        return plain(f[k][0]) if k in f else ""

    # Header
    if not broken:
        if not val("description"):
            add("FIX", "SKILL.md", "no description, so Claude has only the first line of the body to decide when to use this skill.")
        for k in ("description", "when_to_use"):
            if k in f and f[k][0][:1] not in ("\"", "'", "|", ">") and re.search(r"\s#", f[k][0]):
                add("FIX", "SKILL.md:%d" % f[k][1], "everything after ' #' in '%s' is dropped as a comment. Put the value in quotes." % k)
        both = len(val("description")) + len(val("when_to_use"))
        if both > LISTING_MAX:
            add("FIX", "SKILL.md:%d" % f.get("description", f.get("when_to_use"))[1],
                "description plus when_to_use is %d characters; Claude Code cuts it at %d, so the end is never seen when picking a skill. Put the main use first and trim." % (both, LISTING_MAX))
        for k in f:
            if k in FIELDS:
                continue
            near = difflib.get_close_matches(k.replace("_", "-").lower(), FIELDS, 1, 0.85)
            if near:
                add("FIX", "SKILL.md:%d" % f[k][1], "'%s' is not a setting Claude Code knows, so it does nothing. Probably meant: %s." % (k, near[0]))
            else:
                add("LOOK", "SKILL.md:%d" % f[k][1], "Claude Code ignores the field '%s'. Fine if another tool reads it." % k)
        if val("effort").lower() in ("high", "xhigh", "max"):
            add("LOOK", "SKILL.md:%d" % f["effort"][1], "effort is set to %s. Levels were re-tuned for the 5.6 models, which start at medium; keep it only if this job was tested to need it." % val("effort"))
        extra = [k for k in f if k not in PORTABLE]
        if extra:
            add("ELSEWHERE", "SKILL.md", "a claude.ai upload or the Skills API rejects these fields: %s." % ", ".join(extra))
        d = f.get("description", ("", 0))
        if d[0] and d[0][:1] not in "\"'|>" and (": " in d[0] or d[0][0] in "[{"):
            add("ELSEWHERE", "SKILL.md:%d" % d[1], "the description loads in Claude Code, but stricter readers can reject it unquoted. Quotes make it safe everywhere.")
        if len(val("description")) > 1024 or re.search(r"<[A-Za-z/][^<>]*>", val("description")):
            add("ELSEWHERE", "SKILL.md:%d" % d[1], "claude.ai and the Skills API allow at most 1,024 characters and no <tags> in a description.")
        nm = val("name")
        if nm and (not re.fullmatch(r"[a-z0-9-]{1,64}", nm) or "claude" in nm or "anthropic" in nm):
            add("ELSEWHERE", "SKILL.md:%d" % f["name"][1], "claude.ai and the Skills API reject the name '%s' (lowercase letters, numbers and hyphens only, no 'claude' or 'anthropic')." % nm)

    # Every text file
    files = files_of(root)
    rel = {p: os.path.relpath(p, root).replace("\\", "/") for p in files}
    docs = {p: read(p).splitlines() for p in files if p.lower().endswith((".md", ".txt", ".json", ".yaml", ".yml"))}
    skill_text = "\n".join(lines)
    nolist, dead = [], []
    for p, ls in docs.items():
        r, is_md = rel[p], p.lower().endswith(".md")
        material = bool(MATERIAL_DIRS & set(r.lower().split("/")[:-1])) or bool(REPO_FILES.match(os.path.basename(p)))
        prose = views(ls, start if p == md else 0) if is_md else ls
        hard, soft = [], []
        for i, l in enumerate(ls):
            clean = re.sub(r"(`+).+?\1", " ", l) if is_md else l
            if RX_REASON.search(clean) and not RX_NOT.search(clean[:RX_REASON.search(clean).start()]):
                hard.append(i + 1)
            elif RX_REASON_FIELD.search(l) and not RX_NOT.search(l):
                soft.append(i + 1)
        if REPO_FILES.match(os.path.basename(p)):
            hard = soft = []
        if material:
            soft, hard = sorted(hard + soft), []
        if hard:
            add("BLOCKS", "%s:%s" % (r, at(hard)), "asks for Claude's reasoning in the output. Newer models can refuse this, and reading the line can stop an audit. Ask for a short explanation or a summary of what was done. DO NOT OPEN these lines; read the file around them.")
        if soft:
            add("LOOK", "%s:%s" % (r, at(soft)), "has a reasoning field. If it wants the thinking itself, newer models can refuse it; a one-line reason is fine. Read around these lines rather than opening them.")
        if not is_md or material:
            continue
        blanks = [i + 1 for i, l in enumerate(prose) if RX_BLANK.search(l)]
        if blanks:
            add("FIX", "%s:%s" % (r, at(blanks)), "an unfinished placeholder is left in.")
        for i, l in enumerate(prose):
            for t in RX_LINK.findall(l):
                t = unquote(t.split("#")[0].split("?")[0])
                if not t or re.match(r"^[a-z][a-z0-9+.-]*:", t, re.I) or re.search(r"[$<>{}*%]|\.\.\.|^/", t) or "." not in os.path.basename(t):
                    continue
                if not os.path.exists(os.path.join(os.path.dirname(p), t)):
                    dead.append("%s:%d -> %s" % (r, i + 1, t))
        if p != md and len(ls) > LONG_REF_LINES and not any(RX_CONTENTS.match(x) for x in ls[:CONTENTS_WITHIN]) \
                and sum("](#" in x for x in ls[:CONTENTS_WITHIN]) < 3:
            nolist.append("%s (%d lines)" % (r, len(ls)))
        own = [i + 1 for i, l in enumerate(ls) if RX_OWN_PATH.search(l)]
        if own:
            add("ELSEWHERE", "%s:%s" % (r, at(own)), "a path that exists only on one computer.")
    if dead:
        add("FIX", "links", "point to files that do not exist: %s." % "; ".join(dead[:MAX_LINES]))
    if nolist:
        add("FIX", "long files", "no contents list near the top, so a partial read hides what is further down: %s." % ", ".join(nolist[:MAX_LINES]))

    # Files the skill names but does not have, and files nothing in SKILL.md names
    plug = os.path.dirname(os.path.dirname(root))
    gone = sorted({m for m in RX_PATH.findall(skill_text) if not os.path.exists(os.path.join(root, m)) and not os.path.exists(os.path.join(plug, m))})
    if gone:
        add("LOOK", "SKILL.md", "names files that are not in the skill folder: %s." % ", ".join(gone[:MAX_LINES]))
    far, orphan = [], []
    for p in docs:
        r, b = rel[p], os.path.basename(p)
        if p == md or not p.lower().endswith(".md") or REPO_FILES.match(b) or MATERIAL_DIRS & set(r.lower().split("/")[:-1]):
            continue
        folder = r.rsplit("/", 1)[0] if "/" in r else ""
        if b in skill_text or os.path.splitext(b)[0] in skill_text or (folder and re.search(re.escape(folder) + r"/(?:[\w-]*[<\[{*]|\s|`|$)", skill_text)):
            continue
        by = [rel[q] for q in docs if q not in (p, md) and b in "\n".join(docs[q])]
        (far if by else orphan).append(r + (" (through %s)" % by[0] if by else ""))
    if far:
        add("FIX", "SKILL.md", "does not point to %s. Claude may only skim a file it reaches through another file; link it from SKILL.md." % ", ".join(far[:MAX_LINES]))
    if orphan:
        add("FIX", "SKILL.md", "nothing says when to read %s." % ", ".join(orphan[:MAX_LINES]))

    # Where the rules sit
    body = lines[start:]
    prose = views(lines, start)
    size = sum(len(x) + 1 for x in body)
    cut = len(lines) + 1
    if size > KEEP_CHARS:
        n = 0
        for i, x in enumerate(body):
            n += len(x) + 1
            if n > KEEP_CHARS:
                cut = start + i + 1
                break
        add("LOOK", "SKILL.md:%d" % cut, "about %s tokens long. After a long chat is compacted, Claude gets back only roughly the first 5,000, which end near this line." % format(size // 4, ","))
    rules = [i + 1 for i, l in enumerate(prose) if RX_RULE.search(l) and RX_RISK.search(l)]
    late = [n for n in rules if n > min(cut, PARTIAL_READ_LINES)]
    if late:
        add("LOOK", "SKILL.md:%s" % at(late), "a rule about something costly sits far down, where a partial read or a compacted chat can miss it.")
    if rules and "hooks" not in f:
        add("LOOK", "SKILL.md:%s" % at(rules), "a costly rule that is only words. If one miss costs money, data or a client, check whether a script or hook enforces it.")
    if val("context") == "fork":
        chat = [i + 1 for i, l in enumerate(prose) if RX_CHAT.search(l)]
        if chat:
            add("FIX", "SKILL.md:%s" % at(chat), "relies on the chat so far, but context: fork starts this skill without it.")
    order = {"BLOCKS": 0, "FIX": 1, "LOOK": 2, "ELSEWHERE": 3}
    return sorted(found, key=lambda x: order[x[0]])


def text(root, found):
    c = {k: sum(x[0] == k for x in found) for k in ("BLOCKS", "FIX", "LOOK", "ELSEWHERE")}
    return "\n".join(["Quick check: %s" % root.replace("\\", "/")] + ["%-9s %s  %s" % x for x in found]
                     + ["%d blocks, %d to fix, %d to look at, %d only matter elsewhere." % tuple(c.values())])


def selftest():
    import shutil
    import tempfile
    tmp, ok = tempfile.mkdtemp(prefix="wsse-skillcheck-"), []

    def case(name, md, want, never=(), more=None):
        d = os.path.join(tmp, "s%d" % len(ok))
        for r, t in {"SKILL.md": md, **(more or {})}.items():
            p = os.path.join(d, r)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8") as fh:
                fh.write(t)
        got = check(d)
        hit = lambda w: any(g[0] == w[0] and w[1] in g[1] + " " + g[2] for g in got)
        good = all(map(hit, want)) and not any(map(hit, never))
        ok.append(good)
        print("%s %d %s%s" % ("PASS" if good else "FAIL", len(ok), name, "" if good else "\n     " + "\n     ".join(map(str, got))))

    H = "---\nname: a-skill\ndescription: Does a thing. Use when asked.\n---\n"
    try:
        case("a clean skill has no findings that need action", H + "Do the thing.\n", [], [("BLOCKS", ""), ("FIX", ""), ("LOOK", ""), ("ELSEWHERE", "")])
        case("a colon loads in Claude Code: only an elsewhere note", "---\nname: a\ndescription: Helps: a lot. Triggers: x\n---\nx\n", [("ELSEWHERE", "stricter")], [("BLOCKS", ""), ("FIX", "")])
        case("an unclosed quote blocks", "---\nname: a\ndescription: \"Helps\n---\nx\n", [("BLOCKS", "quote")])
        case("no header on line 1 blocks", "\n---\nname: a\n---\nx\n", [("BLOCKS", "line 1")])
        case("text after ' #' is dropped", "---\nname: a\ndescription: Helps with #tags here\n---\nx\n", [("FIX", "' #'")])
        case("a quoted ' #' is fine", "---\nname: a\ndescription: \"Helps with #tags here\"\n---\nx\n", [], [("FIX", "' #'")])
        case("a misspelled setting", H.replace("---\nname", "---\ndisable_model_invocation: true\nname"), [("FIX", "disable-model-invocation")])
        case("a reasoning log blocks and its text is not printed", H + "Keep a running log of your reasoning for zebra choices.\n", [("BLOCKS", "SKILL.md:5")], [("BLOCKS", "zebra")])
        case("a full-reasoning JSON field blocks", H + "```json\n{\"reasoning\": \"your full reasoning\"}\n```\n", [("BLOCKS", "SKILL.md:6")])
        case("a plain reasoning field is a look", H + "```json\n{\"reasoning\": \"one line\"}\n```\n", [("LOOK", "reasoning field")], [("BLOCKS", "")])
        case("a rule against it is not flagged", H + "Never show your reasoning in the reply. Do not write out your thinking.\n", [], [("BLOCKS", "")])
        case("dead link, link in code ignored", H + "[a](references/no.md) and `[b](references/none.md)`\n", [("FIX", "no.md")], [("FIX", "none.md")])
        case("nested-only and long without contents", H + "[a](references/a.md)\n", [("FIX", "through references/a.md"), ("FIX", "references/b.md (120 lines)")], [], {"references/a.md": "see b.md\n", "references/b.md": "x\n" * 120})
        case("a contents list passes", H + "[b](references/b.md)\n", [], [("FIX", "")], {"references/b.md": "## Contents\n" + "x\n" * 120})
        case("a late costly rule", H + "x\n" * 300 + "Never send an invoice over $10,000 without an OK.\n", [("LOOK", "far down"), ("LOOK", "only words")])
        case("fork with chat history", H.replace("---\nname", "---\ncontext: fork\nname") + "Use what we discussed.\n", [("FIX", "context: fork")])
        case("templates are not the skill's own text", H + "Copy templates/t.md.\n", [], [("FIX", "")], {"templates/t.md": "TODO: fill\n[x](gone.md)\n"})
        case("words that only look like blanks", H + "Lorem ipsum hides problems. Strip \"todo:\" from what they typed.\n", [], [("FIX", "")])
        case("files named by a prefix are reachable", H + "Load `rules/font-*.md`.\n", [], [("FIX", "")], {"rules/font-a.md": "x\n"})
        case("a quoted example is a look, not a block", H + "See examples/r.md.\n", [("LOOK", "examples/r.md:1")], [("BLOCKS", "")], {"examples/r.md": "Show your full reasoning.\n"})
        case("too long for the skill list", "---\nname: a\ndescription: %s\n---\nx\n" % ("word " * 320), [("FIX", "1536")])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("%d of %d passed" % (sum(ok), len(ok)))
    return 0 if all(ok) else 1


def main(argv):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
    if argv == ["--selftest"]:
        return selftest()
    args = [a for a in argv if a != "--json"]
    if len(args) != 1:
        print(__doc__.split("\n\n")[1])
        return 2
    root = os.path.dirname(args[0]) or "." if os.path.basename(args[0]) == "SKILL.md" else args[0]
    if not os.path.isdir(root):
        print("Not a folder: %s" % root)
        return 2
    found = check(root)
    print(json.dumps([dict(zip(("level", "where", "message"), x)) for x in found], indent=1) if "--json" in argv else text(root, found))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
