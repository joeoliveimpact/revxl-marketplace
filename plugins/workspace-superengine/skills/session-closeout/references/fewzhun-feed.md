# Feeding Fewzhun

Open this from session-closeout Step 4 (part A) or from the upgrade's last step (part B, `skills/workspace-super-setup/references/upgrade.md` step 6). Never show this file to the user. Fewzhun is a separate plugin that keeps lasting notes; its harvest reads this workspace's closed summaries and drafts notes that wait for the owner's OK. Nothing here blocks closeout or the upgrade: a step that fails gets one plain line, then the work goes on.

## 1. Is Fewzhun here?

Stop at the first check that fails, and say nothing:
1. `.claude/workspace.yml` has `layout: 2` or higher, and its `privacy:` block has no `feed_fewzhun`, or `feed_fewzhun: true`. Any other value means the owner kept this workspace out.
2. A Fewzhun config exists: Glob `.claude/revxl/fewzhun.json` in this folder and each folder above it.
3. Fewzhun's pointer file exists: Read `<home>/AppData/Local/revxl/fewzhun-superengine/cli.json` on Windows (Mac: `<home>/Library/Application Support/`, Linux: `$XDG_DATA_HOME/` or `<home>/.local/share/`, then the same `revxl/...` tail). Use the Read tool, never Bash: Fewzhun's guard blocks shell reads of its folders. Its `cli` value is `<cli>` below; its `version` must be 0.2.5 or later for part A and 0.2.3 or later for part B: before 0.2.5 a harvest can merge unrelated lessons and drop them without saying so, so it is neither offered nor run.

Run every Fewzhun command as `node "<cli>" ...` from the workspace folder.

## 2. Already feeding?

`node "<cli>" check --json`. Read its JSON whatever the exit code: a non-zero exit can come from an unrelated warning.
- No `harvest` field, or `"exit": 3`: stop, silent.
- `harvest.set_up: true`: in part B, stop, silent (the harvest takes the import's lasting facts by itself). In part A, run the harvest now (section 2a), then stop.
- Then `node "<cli>" approvals pending --json`: an `owner` item with `kind: config_change` and `key: harvest` means the change already waits for the owner. Stop, silent.

## 2a. Run the harvest (part A, feeding already on)

Fewzhun has no schedule for the harvest yet (FEWZHUN-96), so closeout runs it, once, after this session's summary is closed.
1. `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" mark "<workspace>"`: it ends every line the person was already asked about with `(suggested)`, so Fewzhun doesn't ask again. The `files` it prints are this closeout's own changes: commit them in Step 8 too. It fails: go on.
2. `node "<cli>" harvest local --json`, with `run_in_background: true`: the first run reads every past session once and checks lessons against each other with Claude, on the person's own plan, which can take some minutes. Go on with closeout. Read its JSON when it ends, whatever the exit code. `ok: false` is the only failure: a `reason` with `ok: true` is just news, and `unconfirmed` and `suggested` are plain counts.
3. `build` holds an id: the harvest asks nothing itself, so run `node "<cli>" approvals send --channel chat --id <build> --json`, show its `show` text and ask with exactly its `ask` input. Never answer it yourself. After a yes, follow the `fewzhun-superengine:fewzhun-approve` skill from its step 3, because an approved note is found only once it is moved in. If the command is refused, or `asked` lists notes that need a yes of their own, say those wait in the Approve tab, or in the chat by asking "what is waiting for my approval?".
4. Say one plain line from its counts, e.g. "Fewzhun drafted 3 notes from your sessions; nothing is kept until you OK it." When `left` or `over.next` is above 0, add "More come with the next closeout." Nothing drafted: say nothing.
5. Failed: "Fewzhun's harvest didn't run: <its line in plain words>. Your closeout is still done." Not fixed in two tries: the closeout's Failure report ([failure-report.md](failure-report.md)).

Add a row to the Step 9 table: `Fewzhun harvest` | drafted N, nothing new, still reading, or failed.

## 3. Which notes group

`node "<cli>" spoke list --json`. Keep the rows with `policy: curated`, without `profile: content` (notes made from outside sources) and without `use: reference` (a guide that must hold no client details, and session notes can name clients). The harvest refuses all the others. None: stop, silent. One: use it. Two or more: the question names up to three of them, one yes option each.

## 4. Part A, closeout: one question

Ask with AskUserQuestion, one question:
- Question: "Want Fewzhun, your notes brain, to learn from your work sessions? It reads your past session notes once, then new ones as you finish them, and drafts notes from what you decided and learned. Nothing is kept until you approve it."
- Options: "Yes, turn it on" (or "Yes, into <group>" per group) and "No, don't ask again".

**Yes:**
1. `node "<cli>" config propose harvest.spoke <group>`. It opens Fewzhun's own approval card and changes nothing yet. Set only this one key: proposing `harvest` whole drops its other settings. Never set a `cutoff`: without one, Fewzhun reads the past sessions once and skips every line it already has a note for.
   - On this computer it prints the card and an AskUserQuestion input: show the card, then ask with exactly that input. Never answer it yourself and never edit Fewzhun's config: the owner's answer applies it.
   - With signed approvals it says the card went to the signer: tell the owner to approve it there.
   - Refused or failed: say "I couldn't turn on Fewzhun feeding: <its line in plain words>. Nothing changed." Not fixed in two tries: the closeout's Failure report ([failure-report.md](failure-report.md)).
2. After the owner answers, run `check --json` again. `harvest.set_up: true`: say "Done. At the next closeout Fewzhun reads your past sessions once and shows you what it drafted." The card rejected: treat it as No.

**No:** add `feed_fewzhun: false` to the `privacy:` block of `.claude/workspace.yml` with Edit (create the block if it is missing; keep its other lines). Say: "Okay, I won't ask again. If you change your mind, ask me to turn on Fewzhun feeding." That later request: remove the line, then run this file from section 2.

When this part asked, add a row to the Step 9 table: `Fewzhun feeding` | on, waiting for the owner's OK, or declined.

## 5. Part B, the upgrade: the import's lasting facts

Only when section 2 found the harvest not set up and the import summary has `[lasting]` lines. Ask: "Fewzhun can keep these <n> long-term notes too. Want me to draft them there for you to OK, all on one approval?" No: nothing more; the facts stay in `sessions/lasting.md`.

**Yes:**
1. For each `[lasting]` line, Write its text (no tag, no `(from ...)` link) to `<tmp>/fewzhun/<n>.md`, then run `node "<cli>" draft --spoke <group> --type <decision for a Decisions line, lesson for a Findings line> --title "<its first 80 characters>" --source wsse:<import id>@<import file date> < "<tmp>/fewzhun/<n>.md"`. Exit 1 (a `blocked:` line) or exit 2 (refused) skips that note; count it.
2. `node "<cli>" draft --build --spoke <group> --plan "Upgrade import: <n> long-term notes"`. It prints the card and an AskUserQuestion input: show the card, then ask with exactly that input.
3. Add `- Fewzhun: <n> lasting facts drafted (build <build id>)` under the import summary's `## Tools used`.
4. Say: "<n> notes are drafted in Fewzhun (<k> were held back by its checks). They count once you OK them."

A failure not fixed in two tries: say which notes were drafted and that the workspace update itself is fine, then follow [failure-report.md](failure-report.md) with `--skill workspace-super-setup`.
