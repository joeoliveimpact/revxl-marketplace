# Inspection checklist

What to judge by reading. The quick check already covers headers, links, contents lists and length.

## Contents
- Will it do the job right?
- Will Claude follow it?
- Will the current models trip on it?
- What Claude Code does with a skill
- Not a problem

## Will it do the job right?

- **Two answers to one question.** The same fact (a price, a deadline, a file name) stated differently in two places.
- **Scripts that are wrong.** Work an example by hand and compare. Watch for a value that is computed and never used.
- **Scripts that hide failure.** A catch-all that prints 0 or nothing makes a failure look like a real answer.
- **Costly rules with nothing behind them.** If one miss costs money, data or a client, words alone aren't enough. Suggest a check inside the script that does the act, or a hook in a settings file or a plugin.
- **Costly steps left loose, easy steps locked down.** Sending, paying and deleting need one exact command. Writing and judging need room.
- **Things that go stale.** Rules tied to a date, or last year's rate left beside this year's.
- **Tools it never says to install**, or five to choose from with no default.

## Will Claude follow it?

- **The rule that matters most is near the top**, before the step it protects.
- **Reference files are linked from SKILL.md**, each with a word on when to open it.
- **Steps say when they're done**, and what to do when a check fails.
- **It doesn't teach what Claude knows.** What an invoice is can go. What this business charges stays.
- **Bulk data sits in its own file**, not in the middle of the instructions.
- **The description says what it does and when**, in words people type, with the main use first. It shouldn't claim another installed skill's requests.

## Will the current models trip on it?

These models follow instructions closely, so an old habit in a skill now does more than its author meant. Report one only when the skill has it.

| In the skill | What happens now | Better |
|---|---|---|
| "Always ask first", "check with me before anything" | Stops on routine steps | Name the few actions that need a yes |
| "Always use a subagent", "delegate everything" | Extra cost and time on small jobs | Say which work splits |
| "Never" for something that has exceptions | Taken as absolute | State the exception or the reason |
| "Read everything", "be exhaustive" | Reads more than the job needs | Name what to read |
| "Be brief" on work that must be complete, such as an audit or a contract review | Leaves points out | Ask for every point, kept tight |
| Formatting bans such as "no lists" | Followed to the letter, even where a list helps | Say when a list is right |
| A pinned `effort` from before 5.6 | The levels were re-tuned | Remove it, or test it |
| Asks for the full reasoning, a scratchpad or a running thought log | Can be refused | Ask for a short explanation or a summary of actions |
| "Double-check your work" with no check named | Repeats work | Name the check and what a failure looks like |

Fable, Opus and Sonnet need less hand-holding than Haiku. Before advising a cut because "the model knows this", say it should be tested with and without.

## What Claude Code does with a skill

Checked against Anthropic's docs, December 2026. Open code.claude.com/docs/en/skills if a finding rests on something not listed here.

- A setting it doesn't know is ignored without an error, so a misspelled one does nothing.
- `disable-model-invocation: true` keeps Claude from starting the skill. It also stops a scheduled task in the session from running it.
- `context: fork` starts the skill without the chat so far.
- `allowed-tools` approval ends with the user's next message. It doesn't last the session.
- `model` applies when a person runs the skill by name. When Claude starts it, the session keeps its model (with `context: fork`, the fork uses it).
- A skill is read once, when it starts. Guidance for the whole job should say so ("after each edit, run the tests").
- After a long chat is compacted, about the first 5,000 tokens of a skill come back.
- `` !`command` `` lines run in Claude Code. They do nothing on claude.ai.

## Not a problem

Don't list these as faults:

- A colon, a bracket or `<angle brackets>` in a description. Claude Code reads them. They matter only for claude.ai, the API and stricter readers.
- `name: plugin:skill` inside a plugin.
- An exact command with "don't change this" on a risky step.
- A one-line role ("You prepare invoices for a small studio").
- The same rule in two files when both copies agree and each file is used alone.
- A long SKILL.md by itself. Claude Code loads all of it at the start. Length matters after compaction, or when another agent reads only part.
