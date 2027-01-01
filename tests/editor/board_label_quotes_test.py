#!/usr/bin/env python3
"""A skill text or script message that says press, tick, untick or open "X" must name a label a board has.

Run: python -X utf8 -I tests/editor/board_label_quotes_test.py   (text only, no browser)
Reads "X", “X”, 'X' and **X** right after those words, in every skills/**/*.md and skills/**/*.py.
"""
import html
from pathlib import Path
import re
import sys

SKILLS = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills"
QUOTED = re.compile(r"""\b(?:press|presses|pressed|tick|ticks|unticks?|open|opens)\s+(?:on\s+)?(?:the\s+|that\s+|its\s+)?"""
                    r"""(?:\*\*([^*]{2,70}?)\*\*|\\?"([A-Z][^"\\]{1,70}?)\\?"|“([^”]{2,70}?)”|'([A-Z][^']{1,70}?)')""",
                    re.I)


def squash(text):
    return " ".join(html.unescape(text).split())


def quotes(path):
    text = path.read_text(encoding="utf-8")
    if path.suffix == ".py":
        text = re.sub(r"""["']\s*\n\s*f?["']""", "", text)   # a message split over two string lines
    for found in QUOTED.finditer(squash(text)):
        label = next(group for group in found.groups() if group)
        if label[0].isupper() or label[0] == "+":
            yield label.strip().rstrip(".,:")


def main():
    boards = squash("\n".join(p.read_text(encoding="utf-8") for p in sorted(SKILLS.rglob("*"))
                              if "boards" in p.parts and p.suffix in (".html", ".js") and not p.name.endswith(".min.js")))
    boards += squash((SKILLS / "editor-doctor/assets/board-client.js").read_text(encoding="utf-8"))
    checked, bad = 0, []
    for path in sorted(SKILLS.rglob("*")):
        if path.suffix in (".md", ".py") and "boards" not in path.parts:
            for label in quotes(path):
                checked += 1
                if label not in boards:
                    bad.append(f"FAIL {path.relative_to(SKILLS).as_posix()}: no board has {label!r}")
    for line in bad:
        print(line)
    # guard against a pattern that silently stops matching anything
    if checked < 5:
        print(f"FAIL only {checked} quoted labels found: the pattern no longer matches the texts")
        return 1
    print(f"{checked - len(bad)} passed, {len(bad)} failed")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
