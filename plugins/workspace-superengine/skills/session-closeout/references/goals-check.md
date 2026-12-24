# The goal pass (Step 6, when goals are owed)

Open this when Step 6 says the goal pass is owed (`goals.status: deferred` in `.claude/workspace.yml`, or the `## Goals` section of CLAUDE.md is missing, empty or still template placeholder text), or when the owner of a declined workspace asks to set goals. Never show this file to the user.

Goals live in CLAUDE.md under `## Goals`, 3 to 6 lines. GOALS.md is retired in layout 2: never create it.

## The pass

1. **Build candidates from evidence, not imagination.** Read this session's summary (Decisions, Findings, Changes, Open items), any corrections the user gave you, and the tools used.
2. **Propose 3 to 6 named goals. Never ask an open question.** "What are your goals?" is the question the owner could not answer at setup and still cannot answer cold. Someone who cannot invent a goal from a blank page can say "yes, that one". Show them in one block, numbered, each with its reason from today:

   ```
   Now that you've worked in here, I can take a real swing at your goals.
   Here's what today suggests. Yes or no to each ... "no" costs nothing.

     1. "Every client call has a written summary in output/ within 24 hours."
        (why: you did three today and asked me to standardise the format)
     2. "Nothing goes out to a client without you seeing it first."
        (why: you stopped me twice today right before a send)

   Yes to all, or just pick numbers ... "1 and 2" is a fine answer.
   ```

3. **Write only what was accepted**, per item, as lines under `## Goals` in CLAUDE.md (create the heading if it is missing), replacing any placeholder lines. Edit nothing else in CLAUDE.md. End each line with its provenance, so the next session knows it was inferred from one day:

   `- Every client call has a written summary in output/ within 24 hours. _(inferred from session YYYY-MM-DD, source_count: 1, provisional: true)_`

   When a later session sees the same thing again, bump `source_count` and re-date the stamp. At 3, drop `provisional`.
4. **Clear the marker only after a goal landed:** `goals.status: set` and `deferred_on: ""` in `.claude/workspace.yml`.

Rules and lasting facts are not proposed here: [suggestions.md](suggestions.md) does that. A lasting fact is already a `[lasting]` item in the summary, and `.claude/rules/overrides.md` holds only the four behaviour rules.

## When it doesn't go that way

- **Every candidate rejected:** write nothing, keep the marker. Say: "No problem, nothing written. I'll take another swing next closeout with fresh evidence."
- **"Stop asking":** honor it now, in this order.
  1. Set `goals.status: declined` and `deferred_on: ""` (create the `goals:` block if the file has none: a decline that isn't written down gets asked again next time).
  2. Replace placeholder lines under `## Goals` with: `_Goals intentionally left unset. The owner asked not to be prompted on YYYY-MM-DD. Say "let's set goals" to reopen._` Without this line the section still looks blank, and the next light check fires again.
  3. Say: "Got it, I'll leave goals alone. Say "let's set goals" whenever you want to pick it back up."
- **Session too thin to guess honestly:** no filler candidates. Say: "Not enough happened today for me to guess at your goals honestly. I'll leave the marker and try again after a real working session."
- **No CLAUDE.md:** the workspace isn't set up. Say so, name workspace-super-setup, change nothing.

## Reopen after a decline (formerly Phase 2.7d)

Only when the user asks ("let's set goals", or any plain equivalent). Nothing here fires on its own.

1. Set `goals.status: unset` and `deferred_on: ""`.
2. Delete the `_Goals intentionally left unset..._` line.
3. Run the pass above now. If this session is too thin, use the thin-session line and set `goals.status: deferred` with today's date.

Clearing `declined` also turns Step 6's drift check back on, since `declined` silences all of it.
