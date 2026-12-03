"""Masking and note-text helpers for the harvest (derived from vault-note-builder's read_source.py `mask`).
The note check itself is the core's (core/schema.mjs checkNote, reached through draft.gate).

mask(text): secrets, keys, long opaque ids, emails, phone numbers -> [KEY] [MASKED] [LONG-ID] [EMAIL] [PHONE].
"""
import re

MASKS = [
    (re.compile(r"\b(?:sk|pk|rk)-[A-Za-z0-9_\-]{12,}|\bgh[po]_[A-Za-z0-9]{12,}|\bxox[abp]-[A-Za-z0-9\-]{10,}"
                r"|\bAKIA[A-Z0-9]{12,}|\bAIza[A-Za-z0-9_\-]{20,}|\beyJ[\w\-]+\.[\w\-]+\.[\w\-]+"), "[KEY]"),
    (re.compile(r"(?i)\b(password|passwd|pwd|passcode|pin|token|secret|api[_ -]?key|cookie|lockbox(?: code)?|"
                r"door code|gate code|combo|combination)\b(\s+(?:is|for\s+\S+))?\s*[:=]?\s+(?=\S*\d)\S+"), r"\1 [MASKED]"),
    (re.compile(r"(?i)\b(password|passwd|passcode|token|secret|api[_ -]?key|cookie)(\s+is|\s*[:=])\s*\S+"), r"\1: [MASKED]"),
    # Opaque tokens: 24+ chars, no hyphen, with a digit and a letter. Kebab names and UUIDs survive.
    (re.compile(r"\b(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{24,}\b"), "[LONG-ID]"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "[EMAIL]"),
    (re.compile(r"(?<!\d)(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)"), "[PHONE]"),
]
STREET = re.compile(r"\b\d+\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|"
                    r"Ln|Lane|Pl|Place|Ct|Court|Blvd|Way|Ter|Terrace|Pkwy)\b")
ID_RX = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
CLAIM_RX = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")   # any list item: -, *, + or 1. / 1)


def mask(text):
    for rx, rep in MASKS:
        text = rx.sub(rep, text)
    return text


def ref_rx(kinds=None):
    """Source refs: <kind>:<id>@<date>. kinds=None accepts any lowercase kind (promote reads older stagings)."""
    k = "|".join(re.escape(x) for x in kinds) if kinds else r"[a-z][a-z0-9-]*"
    return re.compile(rf"\b(?:{k}):[^\s,\])]+@[^\s,\])]+")


def split_note(text):
    m = re.match(r"\A---\n(.*?)\n---\n?(.*)\Z", text.replace("\r\n", "\n"), re.S)
    if not m:
        return None, text
    fm, key = {}, None
    for line in m.group(1).split("\n"):
        k = re.match(r"^([A-Za-z_]+):\s*(.*)$", line)
        if k:
            key = k.group(1)
            fm[key] = k.group(2).strip()
        elif key and line.strip().startswith("- "):
            fm[key] = (fm[key] + " " + line.strip()[2:]).strip()
    return fm, m.group(2)


def list_items(v):
    v = v.strip().strip("[]")
    return [x.strip().strip("'\"") for x in re.split(r",\s*|\s+(?=\S+:\S+@)", v) if x.strip()]


def set_field(note, key, value):
    """Sets one frontmatter field (adds it at the end of the frontmatter when missing)."""
    fm_end = note.find("\n---", 4)
    head, rest = note[:fm_end], note[fm_end:]
    if re.search(rf"^{re.escape(key)}:", head, re.M):
        head = re.sub(rf"^{re.escape(key)}:.*$", lambda _: f"{key}: {value}", head, count=1, flags=re.M)
    else:
        head += f"\n{key}: {value}"
    return head + rest
