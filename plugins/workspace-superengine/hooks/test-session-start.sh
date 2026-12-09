#!/usr/bin/env bash
# Tests for hooks/session-start: runs the hook against temp fixtures and checks
# its output. No Python. Usage: bash hooks/test-session-start.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
HOOK="${HERE}/session-start"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
pass=0
fail=0

check() { # check <name> <condition result 0/1>
    if [ "$2" -eq 0 ]; then pass=$((pass + 1)); echo "PASS $1"; else fail=$((fail + 1)); echo "FAIL $1"; fi
}

PROOT="${HERE}/.."      # the plugin root the hook is told it runs from
HOMEDIR="$T/nohome"     # a home with no marketplace clone: the update check says nothing
run() { # run <workspace>: sets OUT, CODE and CTX (the context with JSON escapes undone)
    OUT="$(CLAUDE_PROJECT_DIR="$1" CLAUDE_PLUGIN_ROOT="$PROOT" USERPROFILE="$HOMEDIR" HOME="$HOMEDIR" bash "$HOOK" 2>/dev/null)"
    CODE=$?
    local raw
    raw="$(printf '%s\n' "$OUT" | sed -n 's/^ *"additionalContext": "\(.*\)"$/\1/p')"
    CTX="$(printf '%b' "$(printf '%s' "$raw" | sed 's/\\"/"/g')")"
}

workspace() { # workspace <dir> <layout or empty>
    mkdir -p "$1/.claude/rules" "$1/sessions"
    : > "$1/CLAUDE.md"
    : > "$1/.claude/rules/overrides.md"
    if [ -n "$2" ]; then printf 'verbosity: standard\nlayout: %s\n' "$2" > "$1/.claude/workspace.yml"
    else printf 'verbosity: standard\n' > "$1/.claude/workspace.yml"; fi
}

summaries() { # summaries <dir> <count>
    local i
    for ((i = 1; i <= $2; i++)); do : > "$1/sessions/2026-12-0${i}-aaaaaa0${i}.md"; done
    : > "$1/sessions/kickoff-2026-12-01-aaaaaa01.md"   # never counted
    : > "$1/sessions/lasting.md"                       # never counted
}

handoff() { # handoff <dir> <built-from count> <item text suffix>
    {
        echo "# My notes kept above the markers"
        echo "<!-- wsse:handoff:start -->"
        echo "# Handoff"
        echo ""
        echo "Built by build_handoff.py on 2026-12-08 from $2 summaries (sessions/ and sessions/archive/). Edit the summaries."
        echo ""
        echo "## Do first (every open P0)"
        echo "- [ ] OI-bbbbbbb2-1 (P0) Run the probe (open 2 days; Side job, bbbbbbb2)$3"
        echo ""
        echo "## Top session: Main work (aaaaaa03, 2026-12-03)"
        echo ""
        echo "- [ ] OI-aaaaaa03-1 (P1) Ship the deck (open 1 days)$3"
        echo "- [ ] OI-aaaaaa03-2 Write the brief (new today)$3"
        echo "- [ ] OI-aaaaaa03-3 Book the call (new today)$3"
        echo ""
        echo "## Side session: Side job (bbbbbbb2, 2026-12-02)"
        echo ""
        echo "- [ ] OI-bbbbbbb2-2 (P2) Tidy the folder (open 2 days)$3"
        echo "- [ ] OI-bbbbbbb2-3 Rename the file (open 2 days)$3"
        echo ""
        echo "## Stale (open more than 30 days)"
        echo ""
        echo "- [ ] OI-cccccccc-1 Old idea (open 40 days; Old, cccccccc)$3"
        echo ""
        echo "Tracker: Linear (team Skills)."
        echo "<!-- wsse:handoff:end -->"
    } > "$1/handoff.md"
}

# 1. Layout 2, 7 open items with a P0, count matches.
W="$T/l2"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 3 ""
start=$(date +%s%N 2>/dev/null || date +%s)
run "$W"
end=$(date +%s%N 2>/dev/null || date +%s)
echo "--- layout-2 brief:"; printf '%s\n' "$CTX"; echo "---"
first_item="$(printf '%s\n' "$CTX" | grep -m1 'OI-')"
check "layout 2: exit 0" "$CODE"
check "layout 2: P0 is first" "$(printf '%s' "$first_item" | grep -q '(P0)'; echo $?)"
check "layout 2: five items shown" "$([ "$(printf '%s\n' "$CTX" | grep -c 'OI-')" -eq 5 ]; echo $?)"
check "layout 2: 2 more shows" "$(printf '%s\n' "$CTX" | grep -q '^2 more in handoff.md.$'; echo $?)"
check "layout 2: stale item listed after the others" "$(printf '%s\n' "$CTX" | grep -q 'OI-cccccccc-1'; [ $? -ne 0 ]; echo $?)"
check "layout 2: not called stale" "$(printf '%s\n' "$CTX" | grep -q 'exist now'; [ $? -ne 0 ]; echo $?)"
check "layout 2: within 2,000 characters" "$([ "${#CTX}" -le 2000 ]; echo $?)"
check "layout 2: output is one JSON object" "$(printf '%s' "$OUT" | grep -q '"hookEventName": "SessionStart"'; echo $?)"
check "layout 2: plain brief header, outside the rules tag" "$(printf '%s\n' "$CTX" | sed -n '/<\/EXTREMELY_IMPORTANT>/,$p' | grep -q '^Session brief (workspace-superengine):$'; echo $?)"
check "layout 2: records-check line" "$(printf '%s\n' "$CTX" | grep -q 'start the records-check agent (Haiku)'; echo $?)"
if [ "${#start}" -gt 12 ]; then echo "timing: $(( (end - start) / 1000000 )) ms"; fi

# 2. The cap holds with very long items.
W="$T/long"; workspace "$W" 2; summaries "$W" 3
long="$(printf ' %.0sxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' 1 2 3 4 5 6)"
handoff "$W" 3 "$long"
run "$W"
check "long items: within 2,000 characters (${#CTX})" "$([ "${#CTX}" -le 2000 ]; echo $?)"
check "long items: each item line at most 200 characters" "$(printf '%s\n' "$CTX" | grep 'OI-' | awk 'length > 200 {bad = 1} END {exit bad}'; echo $?)"

# 2b. Over the cap (a very long config line): items drop from the end into "N more".
W="$T/cap"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 3 "$long"
printf 'layout: 2\nverbosity: %s\n' "$(printf 'v%.0s' $(seq 1 900))" > "$W/.claude/workspace.yml"
run "$W"
check "over the cap: within 2,000 characters (${#CTX})" "$([ "${#CTX}" -le 2000 ]; echo $?)"
check "over the cap: P0 kept, the rest counted" "$(printf '%s\n' "$CTX" | grep -q '(P0)' && printf '%s\n' "$CTX" | grep -qE '^[3-7] more in handoff.md.$'; echo $?)"

# 3. Stale: 4 summary files, handoff built from 3.
W="$T/stale"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 3 ""
: > "$W/sessions/2026-12-08-dddddddd.md"
run "$W"
check "stale: neutral line" "$(printf '%s\n' "$CTX" | grep -qF 'handoff.md was built from 3 summaries; 4 exist now (one may still be in progress).'; echo $?)"

# 3b. An archived summary counts too.
W="$T/arch"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 4 ""
mkdir -p "$W/sessions/archive"; : > "$W/sessions/archive/2026-11-01-eeeeeeee.md"
run "$W"
check "archive: counted, not stale" "$(printf '%s\n' "$CTX" | grep -q 'exist now'; [ $? -ne 0 ]; echo $?)"

# 3c. Missing handoff.md.
W="$T/nohandoff"; workspace "$W" 2; summaries "$W" 1
run "$W"
check "missing handoff: says so" "$(printf '%s\n' "$CTX" | grep -q 'handoff.md is missing'; echo $?)"

# 4. Old layout: no brief.
W="$T/old"; workspace "$W" ""; handoff "$W" 3 ""
run "$W"
check "old layout: exit 0" "$CODE"
check "old layout: no open items" "$(printf '%s\n' "$CTX" | grep -q 'Top open items'; [ $? -ne 0 ]; echo $?)"
check "old layout: one upgrade line" "$(printf '%s\n' "$CTX" | grep -qxF 'This workspace uses the old layout; /workspace-super-setup can upgrade it (one approval, with undo).'; echo $?)"

# 5. Foreign (Clawyer and GoHighLevel): silent.
W="$T/clawyer"; workspace "$W" 2; handoff "$W" 3 ""; echo '{}' > "$W/firm.config.json"
run "$W"
check "foreign Clawyer: silent" "$([ -z "$OUT" ] && [ "$CODE" -eq 0 ]; echo $?)"
W="$T/ghl"; mkdir -p "$W"; : > "$W/coach-profile.md"; : > "$W/pipelines.md"
run "$W"
check "foreign GoHighLevel: silent" "$([ -z "$OUT" ] && [ "$CODE" -eq 0 ]; echo $?)"

# 6. Empty folder: exit 0, no brief.
W="$T/empty"; mkdir -p "$W"
run "$W"
check "empty folder: exit 0, no items" "$([ "$CODE" -eq 0 ] && ! printf '%s' "$CTX" | grep -q 'Top open items\|handoff.md'; echo $?)"

# 7. Corrupt handoff.md: silent brief, exit 0.
W="$T/corrupt"; workspace "$W" 2; summaries "$W" 3
printf '<!-- wsse:handoff:start -->\n- [ ] OI-aaaaaa01-1 (P0) half a file\n' > "$W/handoff.md"   # no end marker
run "$W"
check "corrupt (no end marker): exit 0, no items or handoff line" "$([ "$CODE" -eq 0 ] && ! printf '%s' "$CTX" | grep -q 'Top open items\|handoff.md'; echo $?)"
printf 'abc\000def <!-- wsse:handoff:start -->\n<!-- wsse:handoff:end -->\n' > "$W/handoff.md"      # a NUL byte
run "$W"
check "corrupt (binary): exit 0, no items or handoff line" "$([ "$CODE" -eq 0 ] && ! printf '%s' "$CTX" | grep -q 'Top open items\|handoff.md'; echo $?)"
printf '<!-- wsse:handoff:end -->\n- [ ] OI-aaaaaa01-1 x\n<!-- wsse:handoff:start -->\n' > "$W/handoff.md"   # out of order
run "$W"
check "corrupt (markers out of order): exit 0, no items or handoff line" "$([ "$CODE" -eq 0 ] && ! printf '%s' "$CTX" | grep -q 'Top open items\|handoff.md'; echo $?)"

# 8. A broken workspace.yml layout value: exit 0, no brief.
W="$T/badyml"; workspace "$W" "two"; handoff "$W" 3 ""
run "$W"
check "bad layout value: exit 0, no items" "$([ "$CODE" -eq 0 ] && ! printf '%s' "$CTX" | grep -q 'Top open items\|handoff.md'; echo $?)"

# 9. Item text: tokens masked, control characters and invalid UTF-8 removed, JSON valid.
W="$T/dirty"; workspace "$W" 2; summaries "$W" 1
{
    echo "<!-- wsse:handoff:start -->"
    echo "Built by build_handoff.py on 2026-12-08 from 1 summaries (sessions/ and sessions/archive/)."
    echo "- [ ] OI-aaaaaa01-1 (P0) Rotate sk-ant-api03-AbCdEfGhIjKlMnOp and ghp_ABCDEFGHIJKLMNOPQRSTUVWX01"
    printf -- '- [ ] OI-aaaaaa01-2 Hash 0123456789abcdef0123456789abcdef0123 ok\033[31m red \x07 bell \xff\xfe bad bytes\n'
    echo "- [ ] OI-aaaaaa01-3 Keep plugins/workspace-superengine/scripts/build_handoff.py readable"
    echo "<!-- wsse:handoff:end -->"
} > "$W/handoff.md"
run "$W"
check "dirty: tokens masked" "$(printf '%s\n' "$CTX" | grep -q 'sk-ant\|ghp_ABC\|0123456789abcdef0123' ; [ $? -ne 0 ] && [ "$(printf '%s\n' "$CTX" | grep -o 'REDACTED' | wc -l)" -ge 3 ]; echo $?)"
check "dirty: a path stays readable" "$(printf '%s\n' "$CTX" | grep -q 'plugins/workspace-superengine/scripts/build_handoff.py'; echo $?)"
check "dirty: no control characters in the output" "$(printf '%s' "$OUT" | LC_ALL=C grep -q $'[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'; [ $? -ne 0 ]; echo $?)"
if command -v iconv >/dev/null 2>&1; then
    check "dirty: output is valid UTF-8 (iconv)" "$(printf '%s' "$OUT" | iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; echo $?)"
else   # the hook's fallback keeps ASCII only
    check "dirty: output is ASCII (no iconv here)" "$(printf '%s' "$OUT" | LC_ALL=C grep -q $'[-ÿ]'; [ $? -ne 0 ]; echo $?)"
fi

# 10. Desktop layout: 30 plugin_* siblings and a marketplace clone. One grep reads
# them all; the hook stays under 1.5 s and names the one newer plugin.
R="$T/rpm/acct/org"; HM="$T/home"
mkdir -p "$R/plugin_wsse/.claude-plugin" "$HM/.claude/plugins/marketplaces/revxl-marketplace/plugins"
printf '{\n  "name": "workspace-superengine",\n  "version": "0.17.0",\n  "author": {"name": "x"}\n}\n' > "$R/plugin_wsse/.claude-plugin/plugin.json"
for i in $(seq -w 1 30); do
    mkdir -p "$R/plugin_$i/.claude-plugin" "$HM/.claude/plugins/marketplaces/revxl-marketplace/plugins/p$i/.claude-plugin"
    printf '{\n  "name": "p%s",\n  "version": "1.0.0"\n}\n' "$i" > "$R/plugin_$i/.claude-plugin/plugin.json"
    v="1.0.0"; [ "$i" = "05" ] && v="1.1.0"
    printf '{\n  "name": "p%s",\n  "version": "%s"\n}\n' "$i" "$v" > "$HM/.claude/plugins/marketplaces/revxl-marketplace/plugins/p$i/.claude-plugin/plugin.json"
done
mkdir -p "$HM/.claude/plugins/marketplaces/revxl-marketplace/plugins/workspace-superengine/.claude-plugin"
printf '{\n  "name": "workspace-superengine",\n  "version": "0.17.0"\n}\n' > "$HM/.claude/plugins/marketplaces/revxl-marketplace/plugins/workspace-superengine/.claude-plugin/plugin.json"
PROOT="$R/plugin_wsse"; HOMEDIR="$HM"
W="$T/l2"
s=$(date +%s%N 2>/dev/null || date +%s)
run "$W"
e=$(date +%s%N 2>/dev/null || date +%s)
ms=0; [ "${#s}" -gt 12 ] && ms=$(( (e - s) / 1000000 ))
echo "timing with 30 plugin_* siblings: ${ms} ms"
check "siblings: exit 0" "$CODE"
check "siblings: one update line, for p05 only" "$([ "$(printf '%s\n' "$CTX" | grep -c 'is available')" -eq 1 ] && printf '%s\n' "$CTX" | grep -qF '`p05 1.1.0` is available'; echo $?)"
check "siblings: brief still there" "$(printf '%s\n' "$CTX" | grep -q '(P0)'; echo $?)"
check "siblings: under 1.5 s" "$([ "$ms" -gt 0 ] && [ "$ms" -lt 1500 ]; echo $?)"
PROOT="${HERE}/.."; HOMEDIR="$T/nohome"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
