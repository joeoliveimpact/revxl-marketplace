#!/usr/bin/env python
"""
ig-safe-zones.py - flag anything that lands where Instagram's UI covers it.

Reserve, of a 1080x1920 reel (strictest of the published figures, not an average -
sources range top 108-220, bottom 320-450, right 90-120):

    top 220   account name + follow button
    bottom 450  caption, audio strip, like/share row
    right 120   action rail (like / comment / share / remix)
    left 60     gutter

Leaves a 900x1250 box that always survives. Corroborated independently: the
pixel-panel-explainer spec measures the reference reel's own margins at 72px
left/right and ~140px top on 720x1280 -> 108/210 at 1080x1920.

Text-bearing elements only. Structural cards are exempt on purpose: a creator
card bleeding off the bottom is a design choice (spec rule o1); covered TEXT is
a defect. Pass --all to check every box regardless.

Usage
  python ig-safe-zones.py --page <file.html> [--at 0,1.2]  # measure a real 1080x1920 page in Chrome
  python ig-safe-zones.py --svg <file.html|file.svg>      # scrape SVG frames
  python ig-safe-zones.py --json <boxes.json>             # [{label,x,y,w,h}, ...]
  python ig-safe-zones.py --box LABEL X Y W H             # one-off, canvas px

Options
  --canvas W H   canvas size for --json/--box (default 1080 1920)
  --all          include structural boxes, not just text-bearing ones
  --quiet        only print violations

--page measures every visible text, picture (img, video, svg, canvas) and data-k="name" box, so
mark the face box data-k="face". A picture running edge to edge is footage or background and is
never flagged; data-bleed="why" on an element (or a parent) leaves it out on purpose.

Exit code 1 when anything violates, or when nothing was found to check, so it works as a build gate.
"""
import argparse, html, json, os, re, subprocess, sys, tempfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

RESERVE = {"top": 220 / 1920, "bottom": 450 / 1920, "left": 60 / 1080, "right": 120 / 1080}

# fills/strokes that mark a box as carrying text in our sketches
TEXTISH = ("#333", "D97757", "F0C43C")

# Sketch convention: annotation text (labels ABOUT the frame, which never ship)
# is drawn in the mute grey or the teal. Reel content is ink / white / coral / gold.
# Without this split the checker flags its own margin notes and the signal drowns.
ANNOTATION_FILLS = ("#8a857d", "#007299")


def full_bleed(w, h, W=1080, H=1920):
    """A picture covering the whole frame is footage or a background, not something to keep clear."""
    return w >= W * .95 and h >= H * .95


PAGE_JS = r"""<script>addEventListener('load',async()=>{await document.fonts.ready;const T=__T__,out=[];
const tl=Object.values(window.__timelines||{})[0];
if(!tl)await new Promise(r=>setTimeout(r,3000));
const css=document.getAnimations(),end=tl?tl.duration():Math.max(0,...css.map(a=>{const x=a.effect.getTiming();return ((x.delay||0)+(+x.duration||0))/1000}));
const times=T||(end?[end*.25,end*.5,end*.75,end-.001]:[0]);
const vis=e=>{for(let p=e;p&&p.nodeType==1;p=p.parentElement){const c=getComputedStyle(p);if(c.display=='none'||c.visibility=='hidden'||+c.opacity<.15||p.dataset.bleed!==undefined)return 0}return 1};
for(const t of times){if(tl){tl.pause();tl.seek(t,false)}css.forEach(a=>{a.pause();a.currentTime=t*1000})
 const clip=(e,r)=>{let{left:l,top:t,right:x,bottom:y}=r;for(let p=e.parentElement;p&&p!=document.body;p=p.parentElement)if(getComputedStyle(p).overflow!='visible'){const c=p.getBoundingClientRect();l=Math.max(l,c.left);t=Math.max(t,c.top);x=Math.min(x,c.right);y=Math.min(y,c.bottom)}return{left:l,top:t,right:x,bottom:y,width:x-l,height:y-t}};
 const add=(n,r,k)=>{if(r.width>2&&r.height>2&&r.right>0&&r.left<1080&&r.bottom>0&&r.top<1920)out.push([t,k,n,r.left,r.top,r.width,r.height])};
 const w=document.createTreeWalker(document.body,4);let n;while(n=w.nextNode()){const s=n.textContent.trim(),p=n.parentElement;if(!s||/SCRIPT|STYLE/i.test(p.tagName)||!vis(p))continue;const g=document.createRange();g.selectNodeContents(n);const b=g.getBoundingClientRect(),q=b.height*.1;add(s.slice(0,40),clip(n,{left:b.left,top:b.top+q,right:b.right,bottom:b.bottom-q}),'text')}
 document.querySelectorAll('img,video,svg,canvas').forEach(e=>{if(vis(e)&&!e.closest('[data-k]'))add((e.getAttribute('src')||e.id||e.tagName).slice(-40),clip(e,e.getBoundingClientRect()),'picture')});
 document.querySelectorAll('[data-k]').forEach(e=>{if(vis(e))add(e.dataset.k,clip(e,e.getBoundingClientRect()),'box')})}
const d=document.createElement('pre');d.id='SAFEOUT';d.textContent=JSON.stringify(out);document.body.appendChild(d)})</script>"""


def check_page(page, chrome, times=None, variables=None, env=None, area=(0, 0, 1080, 1920)):
    """(number of things measured, problem lines) for a real page at the given seconds. times=None: across its
    timeline, or once its entrance animations have had 3 s.
    area = (x, y, w, h): where a smaller scene page sits on the 1080x1920 frame."""
    page = Path(page).resolve()
    src = page.read_text(encoding="utf-8")
    if variables is not None:  # a scene page reads its fill from this
        stub = "<script>window.__hyperframes={getVariables:()=>(%s)}</script>" % json.dumps(variables).replace("<", "\\u003c")
        src = re.sub(r"<head[^>]*>", lambda m: m.group(0) + stub, src, count=1)
    fd, name = tempfile.mkstemp(prefix="_safe_", suffix=".html", dir=page.parent)  # beside it, so relative files load
    os.close(fd)
    tmp = Path(name)
    try:
        tmp.write_text(src + PAGE_JS.replace("__T__", json.dumps(times and list(times))), encoding="utf-8")
        dom = subprocess.run([str(chrome), "--headless", "--no-sandbox", "--hide-scrollbars", "--window-size=1080,1920",
                              "--allow-file-access-from-files", "--virtual-time-budget=10000", "--dump-dom",
                              tmp.as_uri()], capture_output=True, timeout=120, env=env).stdout.decode("utf-8", "replace")
    finally:
        tmp.unlink()
    found = re.search(r'<pre id="SAFEOUT">(.*?)</pre>', dom, re.S)
    if not found:
        return 0, ["the page never reported, so nothing was checked"]
    rows = json.loads(html.unescape(found.group(1)))
    bad = [f"not measured: nothing was on screen at {t:g}s" for t in times or () if not any(r[0] == t for r in rows)]
    if not any(kind == "text" or label == "face" for _, kind, label, *_ in rows):
        bad.append("not measured: no text and no data-k=\"face\" box was on screen, so this page is not proven clean")
    seen = set()
    for t, kind, label, x, y, w, h in rows:
        panel = label == "face" and w >= 1080 * .95  # a full-width camera panel is footage
        if panel or kind == "picture" and full_bleed(w, h, area[2], area[3]) or x >= area[2] or y >= area[3]:
            continue  # background, or clipped off the scene's own area
        x, y = x + area[0], y + area[1]
        out = violations(label, x + 1.5, y + 1.5, w - 3, h - 3, 1080, 1920)
        if out and (kind, label) not in seen:  # once, at the first time it shows
            seen.add((kind, label))
            bad.append(f"{t:g}s {kind} '{label}' x {x:.0f}-{x + w:.0f} y {y:.0f}-{y + h:.0f}: {', '.join(out)}")
    return len(rows), bad


def violations(label, x, y, w, h, W, H):
    out = []
    if y < RESERVE["top"] * H:
        out.append("top reserve (account name / follow)")
    if y + h > (1 - RESERVE["bottom"]) * H:
        out.append("bottom reserve (caption / audio / like row)")
    if x < RESERVE["left"] * W:
        out.append("left gutter")
    if x + w > (1 - RESERVE["right"]) * W:
        out.append("right action rail")
    return out


def from_svg(path, include_all):
    """Scrape <rect> and <text> out of every <svg viewBox=...> in the file."""
    src = open(path, encoding="utf-8").read()
    boxes = []
    for si, svg in enumerate(re.finditer(r'<svg[^>]*viewBox="([\d.\s-]+)"(.*?)</svg>', src, re.S), 1):
        vb = [float(v) for v in svg.group(1).split()]
        if len(vb) != 4:
            continue
        W, H = vb[2], vb[3]
        body = svg.group(2)
        for m in re.finditer(r"<rect\b([^>]*)>", body):
            rest = m.group(1)
            at = {k: float(v) for k, v in re.findall(r'(?<![\w-])(x|y|width|height)="([\d.]+)"', rest)}
            if "width" not in at or "height" not in at:
                continue
            x, y, w, h = at.get("x", 0), at.get("y", 0), at["width"], at["height"]
            if w >= W * 0.95 and (h >= H * 0.95 or "data-k=" in rest):
                continue  # the frame border itself, or a full-width face panel (footage)
            textish = any(t in rest for t in TEXTISH) or "data-k=" in rest  # data-k: a face box
            if not textish and not include_all:
                continue
            boxes.append((f"frame {si} rect", x, y, w, h, W, H))
        for m in re.finditer(r"<image\b([^>]*)>", body):
            at = {k: float(v) for k, v in re.findall(r'\b(x|y|width|height)="([\d.]+)"', m.group(1))}
            w, h = at.get("width", 0), at.get("height", 0)
            if w and h and not full_bleed(w, h, W, H) and "data-bleed" not in m.group(1):
                boxes.append((f"frame {si} picture", at.get("x", 0), at.get("y", 0), w, h, W, H))
        for m in re.finditer(r'<text x="([\d.]+)" y="([\d.]+)"([^>]*)>(.*?)</text>', body, re.S):
            x, y = float(m.group(1)), float(m.group(2))
            attrs, txt = m.group(3), re.sub(r"\s+", " ", m.group(4)).strip()
            if not include_all and any(f in attrs for f in ANNOTATION_FILLS):
                continue  # a note about the frame, not something that ships in it
            size = float(re.search(r'font-size="([\d.]+)"', attrs).group(1)) if 'font-size="' in attrs else 8.0
            # approximate ink box from the anchor point
            width = len(txt) * size * 0.55
            x0 = x - width / 2 if 'text-anchor="middle"' in attrs else x
            boxes.append((f'frame {si} text "{txt[:28]}"', x0, y - size, width, size * 1.2, W, H))
    return boxes


def main():
    p = argparse.ArgumentParser(add_help=True)
    p.add_argument("--svg")
    p.add_argument("--page")
    p.add_argument("--at", help="seconds to check with --page, comma separated (default: across the page)")
    p.add_argument("--json")
    p.add_argument("--box", nargs=5, metavar=("LABEL", "X", "Y", "W", "H"))
    p.add_argument("--canvas", nargs=2, type=float, default=[1080, 1920], metavar=("W", "H"))
    p.add_argument("--all", action="store_true")
    p.add_argument("--quiet", action="store_true")
    a = p.parse_args()

    if a.page:
        sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared"))
        import runtime as rt
        count, bad = check_page(a.page, rt.tool("chrome"), a.at and [float(t) for t in a.at.split(",")])
        for line in bad:
            print(("  " if line.startswith("not measured") else "  VIOLATION  ") + line)
        print(f"\n{len(bad)} problem(s), {count} box(es) measured" if bad
              else f"\nclean - {count} box(es) measured, nothing in a reserved zone")
        if not bad:
            print("Only what was on screen was measured; a face is checked only where it is marked data-k=\"face\".")
        return 1 if bad else 0

    if a.svg:
        boxes = from_svg(a.svg, a.all)
    elif a.json:
        W, H = a.canvas
        boxes = [(b["label"], b["x"], b["y"], b["w"], b["h"], W, H) for b in json.load(open(a.json))]
    elif a.box:
        W, H = a.canvas
        L, x, y, w, h = a.box[0], *(float(v) for v in a.box[1:])
        boxes = [(L, x, y, w, h, W, H)]
    else:
        p.print_help()
        return 0

    if not boxes:
        print("NOT CHECKED - nothing was found to measure (use --page on the real page)")
        return 1

    bad = []
    for label, x, y, w, h, W, H in boxes:
        v = violations(label, x, y, w, h, W, H)
        if v:
            bad.append((label, x, y, w, h, W, H, v))

    if not a.quiet:
        print("reserve: top %.1f%% | bottom %.1f%% | left %.1f%% | right %.1f%%"
              % (RESERVE["top"] * 100, RESERVE["bottom"] * 100,
                 RESERVE["left"] * 100, RESERVE["right"] * 100))
        print("checked %d element(s)%s" % (len(boxes), "" if a.all else " (text-bearing only)"))

    for label, x, y, w, h, W, H, v in bad:
        print("  VIOLATION  %s" % label)
        print("             x %.4g..%.4g (%.1f%%..%.1f%%)  y %.4g..%.4g (%.1f%%..%.1f%%)"
              % (x, x + w, x / W * 100, (x + w) / W * 100, y, y + h, y / H * 100, (y + h) / H * 100))
        for r in v:
            print("             -> %s" % r)

    print("\n%d violation(s)" % len(bad) if bad else "\nclean - nothing in a reserved zone")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
