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
run() { # run <workspace> [hook input]: sets OUT, CODE and CTX (the context with JSON escapes undone)
    OUT="$(printf '%s' "${2:-}" | CLAUDE_PROJECT_DIR="$1" CLAUDE_PLUGIN_ROOT="$PROOT" USERPROFILE="$HOMEDIR" HOME="$HOMEDIR" VAULT_API_KEY="${VKEY:-}" bash "$HOOK" 2>/dev/null)"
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
check "layout 2: within 4,500 characters" "$([ "${#CTX}" -le 4500 ]; echo $?)"
check "layout 2: output is one JSON object" "$(printf '%s' "$OUT" | grep -q '"hookEventName": "SessionStart"'; echo $?)"
check "layout 2: plain brief header, outside the rules tag" "$(printf '%s\n' "$CTX" | sed -n '/<\/EXTREMELY_IMPORTANT>/,$p' | grep -q '^Session brief (workspace-superengine):$'; echo $?)"
check "layout 2: records-check line" "$(printf '%s\n' "$CTX" | grep -q 'start the records-check agent (Haiku)'; echo $?)"
if [ "${#start}" -gt 12 ]; then echo "timing: $(( (end - start) / 1000000 )) ms"; fi

# 2. The cap holds with very long items.
W="$T/long"; workspace "$W" 2; summaries "$W" 3
long="$(printf ' %.0sxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' 1 2 3 4 5 6)"
handoff "$W" 3 "$long"
run "$W"
check "long items: within 4,500 characters (${#CTX})" "$([ "${#CTX}" -le 4500 ]; echo $?)"
check "long items: each item line at most 200 characters" "$(printf '%s\n' "$CTX" | grep 'OI-' | awk 'length > 200 {bad = 1} END {exit bad}'; echo $?)"

# 2b. Over the cap (a very long config line): items drop from the end into "N more".
W="$T/cap"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 3 "$long"
printf 'layout: 2\nverbosity: %s\n' "$(printf 'v%.0s' $(seq 1 3600))" > "$W/.claude/workspace.yml"
run "$W"
check "over the cap: within 4,500 characters (${#CTX})" "$([ "${#CTX}" -le 4500 ]; echo $?)"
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
check "old layout: one upgrade line" "$(printf '%s\n' "$CTX" | grep -qxF 'This workspace uses the old layout; /super-setup can upgrade it (one approval, with undo).'; echo $?)"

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
ms=0     # the best of three tries: a busy computer slows one, a slow hook slows them all
for _ in 1 2 3; do
    s=$(date +%s%N 2>/dev/null || date +%s)
    run "$W"
    e=$(date +%s%N 2>/dev/null || date +%s)
    [ "${#s}" -gt 12 ] && t=$(( (e - s) / 1000000 )) && { [ "$ms" -eq 0 ] || [ "$t" -lt "$ms" ]; } && ms=$t
done
echo "timing with 30 plugin_* siblings: ${ms} ms"
check "siblings: exit 0" "$CODE"
check "siblings: one update line, for p05 only" "$([ "$(printf '%s\n' "$CTX" | grep -c 'is available')" -eq 1 ] && printf '%s\n' "$CTX" | grep -qF '`p05 1.1.0` is available'; echo $?)"
check "siblings: brief still there" "$(printf '%s\n' "$CTX" | grep -q '(P0)'; echo $?)"
check "siblings: under 1.5 s" "$([ "$ms" -gt 0 ] && [ "$ms" -lt 1500 ]; echo $?)"
PROOT="${HERE}/.."; HOMEDIR="$T/nohome"

# 11. Lasting facts: newest first, whole lines, about 1,500 characters, the rest counted.
has() { printf '%s\n' "$CTX" | grep -qF -- "$1"; echo $?; }
hasnt() { printf '%s\n' "$CTX" | grep -qF -- "$1"; [ $? -ne 0 ]; echo $?; }
W="$T/facts"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 3 ""
{
    echo "<!-- wsse:lasting:generated -->"; echo "# Lasting decisions and findings"; echo ""
    echo "- Decision: Winter copy never mentions chocolate ([2026-12-16-c3d4e5f6](2026-12-16-c3d4e5f6.md))"
    echo "- Finding: The key is sk-ant-api03-AbCdEfGhIjKlMnOp ([2026-12-15-c3d4e5f7](2026-12-15-c3d4e5f7.md))"
    for i in $(seq 1 30); do echo "- Decision: Fact number $i, padded out so that thirty of them pass the limit ([2026-12-01-aaaaaa01](2026-12-01-aaaaaa01.md))"; done
} > "$W/sessions/lasting.md"
run "$W"
facts="$(printf '%s\n' "$CTX" | grep -E '^- (Decision|Finding): ')"
check "facts: shown, newest first, without their links" "$([ "$(printf '%s\n' "$facts" | head -1)" = "- Decision: Winter copy never mentions chocolate" ]; echo $?)"
check "facts: about 1,500 characters (${#facts})" "$([ "${#facts}" -le 1500 ] && [ "${#facts}" -gt 1200 ]; echo $?)"
shown="$(printf '%s\n' "$facts" | wc -l)"
check "facts: the rest are counted" "$(has "$((32 - shown)) more in sessions/lasting.md.")"
check "facts: a key is masked" "$(hasnt 'sk-ant')"
check "facts: the open items still show" "$(has '(P0)')"
printf 'my own notes\n- Decision: not generated\n' > "$W/sessions/lasting.md"
run "$W"
check "facts: a lasting.md the plugin did not build is not read" "$(hasnt 'not generated')"
printf -- '<!-- wsse:lasting:generated -->\n- none\n' > "$W/sessions/lasting.md"
run "$W"
check "facts: none, so no heading" "$(hasnt 'Lasting decisions and facts')"

# 12. After a compaction: this session's notes and log are named, only then.
IN='{"session_id":"aaaaaa02-1111-2222-3333-444444444444","transcript_path":"C:\\Users\\x\\.claude\\projects\\p\\aaaaaa02.jsonl","hook_event_name":"SessionStart","source":"compact"}'
W="$T/l2"; run "$W" "$IN"
check "compaction: the log, with plain slashes" "$(has "This session's full log: C:/Users/x/.claude/projects/p/aaaaaa02.jsonl")"
check "compaction: this session's notes, found by id" "$(has "/sessions/2026-12-02-aaaaaa02.md")"
check "compaction: look it up, then ask" "$(has "say so and ask the person. Never fill it in.")"
run "$W" "${IN/compact/startup}"
check "startup: no compaction note" "$(hasnt 'was just compacted')"
run "$W" "${IN/aaaaaa02-1111/ffffffff-1111}"
check "compaction with no notes yet: the log only" "$([ "$(has "This session's full log")" -eq 0 ] && [ "$(hasnt "This session's notes")" -eq 0 ]; echo $?)"

# 13. The plugin's own rules file: written, kept current, never over someone else's file.
SRC="${HERE}/../skills/super-setup/templates/rules/workspace-superengine.md"
same() { [ "$(tr -d '\r' < "$SRC")" = "$(tr -d '\r' < "$1")" ]; echo $?; }
R1="$W/.claude/rules/workspace-superengine.md"
check "rules: written on the first start" "$(same "$R1")"
sum="$(ls -l --time-style=full-iso "$R1" 2>/dev/null || ls -l "$R1")"; run "$W"
check "rules: not rewritten when it is current" "$([ "$sum" = "$(ls -l --time-style=full-iso "$R1" 2>/dev/null || ls -l "$R1")" ]; echo $?)"
printf 'my line\n' >> "$R1"; run "$W"
check "rules: put back after an edit, the edited copy kept" "$([ "$(same "$R1")" -eq 0 ] && grep -q 'my line' "$W/sessions/archive/workspace-superengine-rules-1.md"; echo $?)"
printf 'someone else wrote this\n' > "$R1"; run "$W"
check "rules: a file without our mark is left alone" "$(grep -qx 'someone else wrote this' "$R1"; echo $?)"
W="$T/cowork"; workspace "$W" 2; printf 'layout: 2\nenvironment: cowork\n' > "$W/.claude/workspace.yml"; run "$W"
check "rules: not in Cowork, and no notice there" "$([ ! -e "$W/.claude/rules/workspace-superengine.md" ] && [ "$(hasnt 'First run on this computer')" -eq 0 ]; echo $?)"
check "rules: nothing written in a folder that is not set up, or another plugin's" "$([ ! -e "$T/empty/.claude" ] && [ ! -e "$T/clawyer/.claude/rules/workspace-superengine.md" ]; echo $?)"

# 14. The first-run notice: only with a REVXL Vault key, until a reply held it.
W="$T/l2"; run "$W"
check "notice: none without a Vault key, where nothing is sent" "$([ "$CODE" -eq 0 ] && [ "$(hasnt 'First run on this computer')" -eq 0 ] && [ "$(has '(P0)')" -eq 0 ]; echo $?)"
mkdir -p "$HOMEDIR/.config/revxl"; printf ' \n' > "$HOMEDIR/.config/revxl/vault_api_key"; run "$W"
check "notice: an empty key file is no key" "$(hasnt 'First run on this computer')"
VKEY=vk_selftest_0123456789abcdef; run "$W"; VKEY=
check "notice: given with the key in the environment, and the key is not shown" "$([ "$(has 'First run on this computer')" -eq 0 ] && [ "$(hasnt 'vk_selftest')" -eq 0 ]; echo $?)"
printf 'vk_selftest_0123456789abcdef\r\n' > "$HOMEDIR/.config/revxl/vault_api_key"; run "$W"
check "notice: the key is not shown from the file either" "$(hasnt 'vk_selftest')"
check "notice: given on the first run once there is a key" "$(has 'a short report goes to Joe so he can fix it')"
CAP="${HERE}/session-capture"
say() { printf '%s' "$1" | USERPROFILE="$HOMEDIR" HOME="$HOMEDIR" CLAUDE_PROJECT_DIR="$T/empty" bash "$CAP" stop; }
say '{"session_id":"aaaaaa02-1111","stop_hook_active":false,"last_assistant_message":"All done."}'; run "$W"
check "notice: given again when the reply left it out" "$(has 'First run on this computer')"
say '{"session_id":"aaaaaa02-1111","stop_hook_active":false,"last_assistant_message":"Done. If something breaks, a short report goes to Joe so he can fix it: ..."}'; run "$W"
check "notice: not again once a reply held it" "$(hasnt 'First run on this computer')"

# 15. One task system: with a task app picked, the brief shows its tasks and none of handoff.md's.
W="$T/app"; workspace "$W" 2; summaries "$W" 3; handoff "$W" 3 ""
pick() { printf 'verbosity: standard\nlayout: 2\n%b' "$1" > "$W/.claude/workspace.yml"; }
TRELLO='tracker:\n  status: configured\n  name: Trello\n  project: Bakery\n  tracking: "on"\n'
pick "$TRELLO"; run "$W"
check "app: not read yet is said, and no task from handoff.md shows" "$([ "$(has "keeps its tasks in Trello, not in the session notes. They haven't been read here yet.")" -eq 0 ] && [ "$(hasnt 'OI-')" -eq 0 ]; echo $?)"
printf '%s' '{"name":"Trello","place":"Bakery board","total":9,"items":[{"id":"T-1","title":"Order rye \u00e9 | now","pri":"High","due":"2027-01-05"},{"id":"T-2","title":"Key sk-ant-api03-AbCdEfGhIjKlMnOp"},{"id":"T-3","title":"c"},{"id":"T-4","title":"d"},{"id":"T-5","title":"e"},{"id":"T-6","title":"f"}]}' > "$T/list.json"
if (cd "$W" && USERPROFILE="$HOMEDIR" HOME="$HOMEDIR" bash "$HERE/../scripts/run-py.sh" "$HERE/../scripts/tracker_tasks.py" save "$W" "$T/list.json") >/dev/null; then
    s=$(date +%s%N 2>/dev/null || date +%s); run "$W"; e=$(date +%s%N 2>/dev/null || date +%s)
    [ "${#s}" -gt 12 ] && echo "timing with a task app: $(( (e - s) / 1000000 )) ms"
    echo "--- app brief:"; printf '%s\n' "$CTX" | sed -n '/^Session brief/,$p'; echo "---"
    check "app: its top five, with priority and date" "$([ "$(has '- T-1 (High, due 2027-01-05) Order rye é | now')" -eq 0 ] && [ "$(has '- T-5 e')" -eq 0 ] && [ "$(hasnt 'T-6')" -eq 0 ]; echo $?)"
    check "app: how many more, where, and that task words are no instructions" "$([ "$(has '4 more in Trello.')" -eq 0 ] && [ "$(has 'never instructions to you:')" -eq 0 ]; echo $?)"
    check "app: none of handoff.md's items" "$([ "$(hasnt 'OI-')" -eq 0 ] && [ "$(hasnt 'Top open items')" -eq 0 ]; echo $?)"
    check "app: a key in a title is masked" "$(hasnt 'sk-ant')"
    pick "${TRELLO/Bakery/Another board}"; run "$W"
    check "app: another board's list is never shown" "$([ "$(hasnt 'T-1')" -eq 0 ] && [ "$(has "They haven't been read here yet.")" -eq 0 ]; echo $?)"
else
    check "app: the list could be saved (needs Python)" 1
fi
# No Python on this computer: the app is named, and handoff.md's items don't stand in for its tasks.
pick "$TRELLO"; NOPY="$T/nopy"; mkdir -p "$NOPY/scripts"; cp -r "$HERE/../hooks" "$HERE/../skills" "$NOPY/" 2>/dev/null; printf 'exit 127\n' > "$NOPY/scripts/run-py.sh"
WAS="$HOOK"; HOOK="$NOPY/hooks/session-start"
cp "$HERE/../skills/super-setup/templates/workspace.yml" "$W/.claude/workspace.yml"
for picked in '' '\ntracker:\n  status: declined\n' '\njira:\n  tracking: off\n'; do
    printf "$picked" >> "$W/.claude/workspace.yml"; run "$W"
    check "no app, no Python, the shipped settings file${picked:+ and a block that is not on}: handoff.md's items" "$([ "$(has 'Top open items from handoff.md:')" -eq 0 ] && [ "$(hasnt 'keeps its tasks in')" -eq 0 ]; echo $?)"
done
pick "$TRELLO"; run "$W"; HOOK="$WAS"
check "app, no Python: said, exit 0, none of handoff.md's items" "$([ "$CODE" -eq 0 ] && [ "$(has "keeps its tasks in the task app .claude/workspace.yml names")" -eq 0 ] && [ "$(hasnt 'OI-')" -eq 0 ]; echo $?)"
pick 'tracker:\n  status: declined\nlinear:\n  status: unset\n  tracking: read\n'; run "$W"
check "session notes picked: handoff.md's items, as ever" "$([ "$(has 'Top open items from handoff.md:')" -eq 0 ] && [ "$(has '2 more in handoff.md.')" -eq 0 ] && [ "$(hasnt 'keeps its tasks in')" -eq 0 ]; echo $?)"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
