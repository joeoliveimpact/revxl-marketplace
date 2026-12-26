---
name: fewzhun-check
description: >
  Checks the client's Fewzhun brain and says in plain English what works and what to fix next: the
  config, the search engine and its index, drafts waiting for approval, old unnamed approvals, the
  agents' rule files, Jev, and on a server the search service, tokens and nightly jobs. Use for "is
  the brain working", "check the brain", "brain health", "fewzhun check", "why can't I search the
  brain", "are my rule files up to date", "why can't my bot reach
  the brain", "did the nightly graph run", "run the done-test". NOT for setup (fewzhun-setup),
  searching (fewzhun-use) or approving (fewzhun-approve).
---

# fewzhun-check: is the brain healthy?

## Output contract (every run, in this order)

1. A one-line verdict: "The brain is working", "The brain works, with N things to fix", or "The brain is not set up / is down".
2. One plain line per area, marked ✓ ok, ⚠ needs attention or ✗ broken: setup file, search engine, search index, word list, waiting approvals, old unnamed approvals, rule files, Jev, Jev's log (on a server also: service, access, meaning search, hidden notes, privacy, the bot, sync, graph, nightly drafts). Never paste raw lines, paths or JSON to the client.
3. Under every ⚠ or ✗: the next fix, either what Claude will do on a yes or the one thing the owner does (a click path, never a command).
4. On any failure you can't fix in two tries: what went wrong in plain words, then the failure report offer below.

## Re-invoke guard (read before step 1)

- If the conversation was compacted since this skill loaded, invoke this skill again before going on.
- This check only reads. It changes nothing unless the owner says yes to a named fix.
- Never run the search engine's own `status` command (`obsidian-hybrid-search status`): it rewrites the index. Never run a forced reindex.
- Never print, echo or `cat` a token, key or token file. Never write to the approvals folder.

## Ground rules

- **Nobody types a command.** Claude runs each command in the Bash tool.
- Plain English first, then the term once: "index (what the search engine keeps on your notes to find them fast)".
- `<fz>` = `node "${CLAUDE_PLUGIN_ROOT}/cli/fewzhun.mjs"` from the workspace folder. Server: `sudo -n fewzhun` (without admin rights, `fewzhun status` only, and say the full check needs an admin session).

## 1. Run the check

`<fz> check` prints one line per area and exits 0 (all fine), 1 (something blocked) or 3 (needs setup). `no Fewzhun config found`: "The brain isn't set up here yet"; offer the fewzhun-setup skill and stop. Exit 3 whose only ⚠ is `index: not built yet` for spokes with no notes is a fresh setup working as expected: say the index fills in once notes arrive, and don't loop.

## 2. What each line means and the next fix

| The line says | Plain meaning | Next fix |
|---|---|---|
| `version: Fewzhun <x>` | The version running here. | none |
| `config: <file> (local)` or `(server)` | The setup file was found and is valid. | none |
| `config: ... 0.1.0 file, read-only` | An older server setup; it still works. | None now; the installer's team moves it on the next upgrade. |
| `the config does not load: ...` | The setup file has a mistake; the message names the setting. | Claude reads the file with the Read tool and names the bad line and its fix in plain words. Claude may not save it (the guard denies it): the owner opens it in their own editor (Windows: File Explorer, right-click the file, Open with, Notepad; Mac: Finder, right-click, Open With, TextEdit), makes that one change, saves, and says done. Then check again. |
| `Blocked by Fewzhun's guard: ...` (a refused tool call) | Claude tried something only a person or Fewzhun itself may do; the reason names it. | Do it the skills' way; never work around the guard or retry in another form. If it names `guard allow-once <sha>`: the fewzhun-use skill, Ground rules. |
| `approvals: signed only (install ...; ... key(s): <fingerprint>)` | Approvals on this server are signed off the box. | none (the installer's team can compare the fingerprint) |
| `approvals: not signed (normal for a local install)` | Approvals on this computer are answered in the chat, which is how a local install works. | none |
| `approvals: not signed` on a server | The signer is not connected yet, so nothing on this server can be approved. | Tell the owner the installer's team still has to connect it; offer the failure report. |
| `approvals: nobody may approve here yet: ...` | This brain was set up before version 0.2.3 and names nobody who may approve, so every approval is refused. | Local: ask the owner in plain words who should approve (usually them), run the `config propose approvals.approvers` command the line gives with their name in place of THEIR NAME, and ask the question it prints with AskUserQuestion; the owner's own Approve fixes it. Whoever uses this computer's login then approves under that name, so it must be the person who uses this computer. Never write an approver yourself. Server: the installer's team sets it. |
| `approvals: nobody at this computer can approve: <names> may, ...` | This workspace is on a computer none of the named people uses, so every approval here is refused. Normal on a new computer. | If this is the owner's new computer: run the command in the line with their name in place of THEIR NAME and ask the question it prints. On a helper's computer, leave it. `was asked and said no`: leave it unless the owner brings it up. |
| `approvals: nobody at this computer can answer; <name> answers in Telegram` | Approvals happen in Telegram, not here. | none; send cards to Telegram |
| `approvals: the pane's buttons work here for notes, but nobody at this computer can answer a setting change ...` | The owner may approve in the pane only, and the pane can't answer a setting. | As for the line above: the command in the line, with the owner's name. |
| `approvals: N note(s) are approved but not moved in yet ...` | The owner said yes, and the notes are not in search or the rule files yet. | The fewzhun-approve skill, step 3. On a server the 15-minute job does it. |
| `notes: N note(s) are online-only, not on this computer ...` | OneDrive (or another sync app) has not brought these notes to this computer. Search can miss them. | Tell the owner: in File Explorer, right-click the notes' folder, "Always keep on this device". When they are there, `<fz> engine reindex`. |
| `harvest: FAILED ...` | The last run that turns session notes into drafts stopped; the reason follows. Nothing is lost: the next run tries again. | Explain the reason. The same reason twice: offer the failure report. |
| `harvest: last ran N days ago, and M session(s) closed since are not read` | Nobody ran it lately. | Say first that a run can make up to 300 small checks (about one dollar twenty of their Claude plan, usually far less). On a yes: `<fz> harvest local`. |
| `harvest: ok at ...` | The last run that turns session notes into drafts worked. | none |
| `harvest: switched on, never ran yet` | The owner turned it on and nothing has run. | As in the row above: the cost, then on a yes `<fz> harvest local`. |
| `... the signer for this install has not been updated yet and does not know this kind of card` | The approval service is older than this Fewzhun. Nothing reached the owner. | Tell the owner in plain words; whoever set up Fewzhun updates the signer. Trying again does not help. |
| `loop: FAILED ...` | The 15-minute job that applies approvals failed (the reason follows). | Explain the reason; a signer that can't be reached keeps the last good rule files. |
| `search engine: missing` | Search isn't installed on this computer. | On a yes: `<fz> engine install` (about 650 MB on disk once, then offline). |
| `index: not built yet for <spokes>` | Search has not read those spokes yet. Normal for a spoke with no notes. | On a yes: `<fz> engine reindex`, once. |
| `vocabulary: does not load` | The word list used for tags is damaged. | Claude reads the message and shows the fix. |
| `approvals: N notes waiting, M of them in K build(s)` | N notes wait for a person's yes; M of them sit on K build approval(s), one yes or no each. | Offer the fewzhun-approve skill. |
| `... draft(s) without a valid id` | Some drafts can't be approved until they have an id. | Offer to fix their `id` line (lowercase letters, digits, hyphens). |
| `approvals: N unnamed decision(s) that do not count` | Old yes/no answers with no name on them never count. | The fewzhun-approve skill sends those drafts again so a named person decides. |
| `rules: N file(s) out of date` | The agents' rule files are behind the approved notes. | Offer `<fz> rules --dry-run`, then `<fz> rules` on a yes (the fewzhun-approve skill, step 4). |
| `rules: refused <output>: ...` | A rule file can't be rebuilt safely (a rule without an id, two rules with one id, a note not on this computer). | Explain the named reason; nothing was overwritten. |
| `rules: not in force: <id> ...` | A rule is marked active but nobody approved that exact text, so agents don't get it. | Offer the fewzhun-approve skill to send it for a yes. |
| `rules: <file> was changed by hand (drift)` | Someone (or something) edited a generated rule file. Generated files are never hand-edited. | Tell the owner. `<fz> rules` (on a server, the loop within 15 minutes) puts it back to the rules in force and keeps a copy of the changed file; if the change was meant, make it a note and send it for approval. |
| `rules: stray: <file> ...` | A rule file named like Fewzhun's that Fewzhun did not make; agents still read it. | Ask the owner whose it is; remove it only on their yes. |
| `rules: <file> does not match the approved notes it was built from (...)` | A rule file holds something the approved notes do not say (a note changed since, or a line that got in some other way). | Offer `<fz> rules`, which rewrites it from the rules in force; if it comes back, offer the failure report. |
| `rules: warning: ...` | A rule note lacks a field its rule file needs (so it is left out of that file), or its approval failed its check or was never checked; the message says which. | Explain the named reason. A missing field: offer to add it to the note (it then needs a new yes). An approval check: the fewzhun-approve skill, step 4. |
| `rules: retired: <id>` | The owner retired that rule; it is no longer in the rule files or in search. | none |
| `Jev: none` | Jev (an optional helper model) is not set up. | Nothing to fix. |
| `Jev: key` or `proxy` | Jev is set up and runs in shadow mode: it suggests, nothing acts on it. | none |
| `Jev: declined` | The owner said no to Jev; that is kept. | none |
| `lint: ...` after Jev | A Jev question is worded badly for this install (the message names it, for example a spoke called none or a note type with no description). | Explain the named reason; offer the fix it names (a spoke description: `<fz> spoke set <name> --description "..."`; a type: `jev.type_criteria` in the config). |
| `Jev shadow log: N MB` | How much Jev has logged on this computer. It grows only while Jev is set up. | Report the size; nothing to fix. |
| `failure reports: N saved on this computer and not sent`, then one `failure report: <date> <time>, skill <skill>, step <step>` line each, newest first | Failure reports that never reached Joe (no reporting key, or the relay was down). Over 10: the newest 10, and `<fz> check --details` lists all. | Tell the owner each one in plain words (when, which skill, which step). Nothing to fix; they stay on this computer. |

## 3. Search works for real (local)

When the engine and index lines are fine, one real search proves it: `<fz> search "<a word from a note the client approved>"`. A hit = ✓. `Nothing in the brain matches that.` (exit 4) with approved notes present: run `<fz> engine reindex` once on a yes and try again; still nothing, report it.

## 4. On a server

After `sudo -n fewzhun check`, follow `${CLAUDE_PLUGIN_ROOT}/references/server-check.md`: the service, the done-test, the nightly jobs, what each failure means, and the owner's open steps.

## 5. Tell the owner

Follow the output contract. Example: "The brain works, with 2 things to fix. ✓ Setup file. ✓ Search engine. ✓ Search index. ⚠ 3 notes wait for your yes: want to go through them now? ⚠ Your agents' rule files are behind by 1 rule: I can update them after you see what changes. ✓ Jev is not set up (optional)."

## Failure report (offer after any failure you can't fix in two tries)

Tell the client what went wrong in plain words, and whether anything was charged or changed. Then offer:
"Want me to send Joe a short report so he can fix it? You'll see exactly what's in it first."

1. With the Write tool, put in `.fewzhun-superengine/reports/report-body.md` what the client asked for, the failed step,
   the command shape and the error output. Never a key or the client's own content (notes, contacts, messages, file text).
2. Draft it with a short summary. Put the summary, step and error line in single quotes, with no apostrophes or script names:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin fewzhun-superengine --plugin-version 0.2.4 --skill fewzhun-check --step '<step>' --error-line '<the error line>' --summary '<headline>' --body-file .fewzhun-superengine/reports/report-body.md`

3. Show the client the exact preview it prints (between the PREVIEW lines) and ask: "Send this to Joe, or skip?"
4. Send, using the path after `DRAFT:`:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "<draft path>"`

`SENT`: Joe has it (sent through his report relay). `SAVED LOCALLY: <path>`: not sent (this install has no reporting key,
or the relay was down); tell the client it is kept at that path. Skip instead:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "<draft path>"`

No `python`? Use `python3`, then `py`. If none runs, nothing was sent: tell the client the details are in `.fewzhun-superengine/reports/report-body.md` in the workspace folder.
