#!/usr/bin/env python3
"""Nightly harvest: new items from the configured sources become draft notes that a person approves.

    python3 harvest.py run                              the nightly job (stages drafts, sends the cards)
    python3 harvest.py list [YYYY-MM-DD]                 list staged drafts (newest night by default)
All take --config PATH (default $FEWZHUN_CONFIG, $FEWZHUN_BOX_CONFIG, /etc/fewzhun/brain.json, or the
0.1.0 /etc/fewzhun-box/brain.json).

Never touches the vault or git. Drafts land in <root>/staging/YYYY-MM-DD/ (0700). The harvest has no
approval path of its own: with signed approvals each draft goes straight to the signer as its own card
(`fewzhun approvals send --channel telegram`), the 15-minute loop pulls the signed decisions, and
`fewzhun promote` (core) makes an approved draft active in the agent's clone. The 0.1.0 `decide`, `post`
and `drain` commands and their approvals.jsonl / taps.jsonl rows are gone: those rows never counted
(`fewzhun approvals legacy` lists any that are left). notify, when set, gets a summary card for people
to read; it decides nothing. The gates are the core's (draft.gate). Jev, when set up, judges each fed
item in shadow (draft.jev_shadow) and changes nothing.
"""
import argparse, datetime as dt, json, os, re, shutil, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import boxlib, claude_guard, collect, draft  # noqa: E402
import ledger as L                             # noqa: E402

DATE_RX = re.compile(r"\d{4}-\d{2}-\d{2}")
JOB = "harvest"
CLI_DRAFTS_FROM = 51       # `fewzhun draft` on a server numbers its staged drafts from 51 (core/draft.mjs)


def staging(cfg):
    return boxlib.p(cfg, "staging")


def _index(cfg, date):
    with open(os.path.join(staging(cfg), date, "index.json"), encoding="utf-8") as f:
        return json.load(f)


def list_drafts(cfg, date=None):
    """Read the index without writing any files. Decisions: fewzhun approvals pending."""
    if date is None:
        st = staging(cfg)
        dates = sorted(name for name in os.listdir(st) if DATE_RX.fullmatch(name)
                       and os.path.isfile(os.path.join(st, name, "index.json"))) if os.path.isdir(st) else []
        if not dates:
            print("no staged harvests")
            return 0
        date = dates[-1]
    if not DATE_RX.fullmatch(date):
        sys.exit("date must be YYYY-MM-DD")
    try:
        idx = _index(cfg, date)
    except FileNotFoundError:
        sys.exit(f"no harvest on {date}")
    print(f"Harvest {date}")
    if not idx.get("drafts"):
        print("no staged drafts")
    for d in idx.get("drafts", []):
        print(f"#{d['n']} {d['id']} | {d.get('title', d['id'])}")
    for n, d in enumerate(idx.get("blocked", []), 1):
        print(f"blocked #{n} {d['id']} | {d.get('title', d['id'])} | blocked: {'; '.join(d.get('why', []))}")
    return 0


def header_text(date, blocked, dropped, n):
    lines = [f"Brain drafts for {date}: {n} to review."]
    if blocked:
        lines.append(f"Blocked by the threat scan (not staged): {blocked}")
    if dropped:
        lines.append(f"Dropped (failed checks or over the cap): {dropped}")
    return "\n".join(lines)


def send_card(cfg, date, drafts, header):
    """notify gets {"kind": "card", ...} on stdin: one entry per draft with the full text, for people to
    read. It decides nothing: each draft is approved on its own card (signer). Returns True/False, or None
    when notify is not configured."""
    payload = {"kind": "card", "date": date, "header": header,
               "approve": "each draft is approved on its own card (fewzhun approvals send); a reply here decides nothing",
               "drafts": [{k: d[k] for k in ("n", "id", "title", "type", "folder", "file", "sha256", "conflict",
                                             "collides")} | {"text": draft.block(d)} for d in drafts]}
    return boxlib.notify(cfg, payload)


def signing_required(cfg):
    """core/config.mjs checkSigning: required as set, else true on a server once a public key is listed."""
    s = (cfg.get("approvals") or {}).get("signing") or {}
    return s.get("required") if isinstance(s.get("required"), bool) else bool(s.get("public_keys"))


def send_to_signer(cfg):
    """Tonight's drafts (and any other undecided one) go to the signer as cards, through the core CLI.
    An open card is never sent twice. -> {"code", "sent", "skipped", "problems"} or None (no signing)."""
    if not signing_required(cfg):
        return None
    rc, out = draft.cli(["approvals", "send", "--channel", "telegram", "--json"], "", cfg, timeout=600)
    out = out if isinstance(out, dict) else {}
    return {"code": rc, "sent": len(out.get("sent") or []), "skipped": len(out.get("skipped") or []),
            "problems": [f"{p.get('what')}: {p.get('reason')}" for p in out.get("problems") or []][:20]}


def run(cfg, now=None):
    h = cfg["harvest"]
    if not h.get("enabled"):
        print("harvest disabled in config; nothing to do")
        return 0
    now = now or boxlib.now(cfg)
    date = now.astimezone(boxlib.tz(cfg)).strftime("%Y-%m-%d")
    st = staging(cfg)
    night = os.path.join(st, date)
    os.makedirs(st, mode=0o700, exist_ok=True)
    os.chmod(st, 0o700)
    res = {"drafts": [], "blocked": [], "dropped": []}
    shadow = []
    with boxlib.Lock(st):
        path = os.path.join(st, "ledger.json")
        led = L.load(path)
        if os.path.exists(os.path.join(night, "index.json")):
            print(f"{date}: already harvested; nothing to do")
            return 0
        fresh = not os.path.isdir(night)       # `fewzhun draft` may have staged into tonight already
        try:
            os.makedirs(night, mode=0o700, exist_ok=True)
            inp = os.path.join(night, "input.md")
            fed, marks, counts = collect.collect(cfg, led, now, inp)
            cost = None
            if fed:
                with open(inp, encoding="utf-8") as f:
                    text = f.read()
                claude_guard.wait_ready(cfg, JOB)                 # last check, then launch at once
                result = claude_guard.run_claude(cfg, draft.system_prompt(h), text)
                reply, cost = result.get("result") or "", result.get("total_cost_usd")
                boxlib.write_private(os.path.join(night, "reply.md"), reply)
                res = draft.process(reply, {r for _, r in fed}, draft.known_ids(cfg, night, led), h)
            draft.stage(night, res)
            text = draft.card(date, res, counts)
            boxlib.write_private(os.path.join(night, "card.md"), text)
            # Commit to the ledger only now: a failed night leaves every item for the next one.
            outcome = {}
            for state in ("dropped", "blocked", "drafted"):          # strongest outcome wins
                for d in res["drafts" if state == "drafted" else state]:
                    for r in d["refs"]:
                        outcome[r] = (state, d["id"])
            for _, r in fed:
                s, did = outcome.get(r, ("no-claim", ""))
                L.mark(led, r, s, date, did)
            led["marks"].update(marks)
            L.save(path, led)
            shadow = [(r, outcome.get(r, ("no-claim", ""))[0] == "drafted") for _, r in fed]
        except Exception as e:
            # Remove the half night so a retry starts clean (no index.json = not harvested). Drafts that
            # `fewzhun draft` staged into tonight before the run are kept.
            if fresh:
                shutil.rmtree(night, ignore_errors=True)
            else:
                for name in os.listdir(night) if os.path.isdir(night) else []:
                    m = re.match(r"^(\d{2,})-.*\.md$", name)
                    if name in ("input.md", "reply.md", "card.md", "index.json") or (m and int(m.group(1)) < CLI_DRAFTS_FROM):
                        os.remove(os.path.join(night, name))
                shutil.rmtree(os.path.join(night, "blocked"), ignore_errors=True)
            boxlib.write_status(cfg, JOB, False, date=date, reason=f"{type(e).__name__}: {e}"[:500])
            raise
    draft.jev_shadow(cfg, os.path.join(night, "input.md"), shadow)
    posted = cards = None
    if res["drafts"]:
        posted = send_card(cfg, date, res["drafts"],
                           header_text(date, len(res["blocked"]), len(res["dropped"]), len(res["drafts"])))
        cards = send_to_signer(cfg)
    boxlib.write_status(cfg, JOB, True, date=date, fed=len(fed), counts=counts, staged=len(res["drafts"]),
                        blocked=len(res["blocked"]), dropped=len(res["dropped"]), cost_usd=cost,
                        card_posted=posted, cards=cards)
    print(text, end="")
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--config")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("run")
    sub.add_parser("list").add_argument("date", nargs="?")
    a = ap.parse_args(argv)
    try:
        cfg = boxlib.load_config(a.config)
    except (OSError, ValueError, TypeError) as e:
        print(f"harvest config: {e}", file=sys.stderr)
        return 2
    if a.cmd == "list":
        return list_drafts(cfg, a.date)
    try:
        return run(cfg)
    except claude_guard.GuardRefused as e:
        print(f"harvest refused: {e}", file=sys.stderr)
        return e.exit_code
    except Exception as e:
        print(f"harvest failed: {type(e).__name__}: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    os.umask(0o077)
    sys.exit(main())
