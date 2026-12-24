# Closing a summary that was written as the session ran

Open this from Step 2 when this session's file already exists: the in-progress file the plugin's hooks and the session-curator agent kept while the session ran, or a file an earlier closeout closed. Instead of re-reading the whole session, you read the file plus only what came after its mark. Never show this file to the user.

`python` means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`, as in SKILL.md.

## What is already in the file

- **Decisions** lines starting `Asked:` hold a question asked with AskUserQuestion and the person's answer, word for word, with the UTC time. Code wrote them. Keep each one as it is; add `[lasting]` where the choice stays true beyond this session.
- **Changes** lines code wrote: `- <path>: new`, `edited` or `rewritten`, `- commit <hash> (<branch>): <subject>`, `- pushed <refs> to <remote>`, `- PR opened: <url>`, `- PR merged: <ref>`. You may replace the word after a path with what changed. Never add the same path twice.
- **Findings, Fixes and Open items** the curator added in delta saves. Some carry `unsure:` (part 2).
- **`curated_to:`** in the frontmatter: the byte offset in the `transcript:` file up to which the record is complete. Code moves it when its check finds nothing new; the curator moves it after a delta save.
- A title starting `In progress:` was made by code from the first prompt. Replace it.

## 1. Read only what came after the mark

1. Read the file.
2. **Same transcript** (`transcript:` is the path Step 2 item 2 found) **and a `curated_to:` above 0:** run
   `python "${CLAUDE_PLUGIN_ROOT}/scripts/extract-transcript.py" "<transcript>" --from-byte <curated_to>`
   It prints the conversation after the mark. A `0 conversation blocks after byte` line means nothing was said since: that is normal.
3. **Another transcript** (a resume moved the session to a new log), **or no `curated_to:`, or 0:** run the same command with `--from-byte 0` on this session's transcript. This is the only case in which closeout reads the whole log.
4. **No Python** (exit 127): use what you remember of the session after the file's `updated:` time.
5. Add what the stretch holds to all seven sections, in Step 2's shape, skipping anything the file already has in any wording. What you remember of the latest turns counts too: the transcript can lag the last message.

## 2. Settle every `unsure:` line

An unsure line is never dropped quietly, and Fewzhun learns from it only once it is settled. Search the file for `unsure:`. Check each line first against the stretch and what you know, then against the session's log: Grep `transcript:` with output_mode content, -o true and a tight pattern such as `.{0,200}<key words>.{0,300}` (never Read it, its lines are huge). The newest words on a point win.

- **Right:** delete the `unsure: ` marker and keep the line.
- **Wrong, or already done:** delete the line. An `unsure:` line is the one kind of line closeout may delete: nothing has read it as final, because the harvest reads closed files only. An Open items line with an `OI-` id is the exception: handoff.md may already list it, so never delete it. Close it with `- closes: <its id>: not needed (checked at closeout)`.
- **The log says something else:** correct the line to what the log says, and delete the marker.
- **The log can't settle it:** ask the person, once. Put these lines in one AskUserQuestion box, up to 4, most useful first, each as one plain question: "On 12.09 I noted that gift boxes cost 2.35 each. Is that right?" Options: "Yes", "No" and "I don't know". Yes: delete the marker. No, with the right answer: correct the line and delete the marker. No, with nothing more: delete the line (an `OI-` item: close it, as above). "I don't know", no answer, nobody there to ask, or a line past the fourth: delete the marker and end the line with `(unconfirmed)`, after any tag.

`(unconfirmed)` means it was asked about or can't be: never ask about that line again. If the answer turns up later, take the mark off. A closed file holds no `unsure:` line.

## 3. Close it

In the frontmatter: `status: closed`; `updated:` now; `title:` one line saying what the session did; `transcript:` this session's newest log; `curated_to:` the transcript's size now (`wc -c < "<transcript>"`), so a later closeout of this session reads only what follows. Keep every other field exactly. Then go on to Step 3 of SKILL.md.

## Closeout run a second time

The same three parts. The closed file keeps the `curated_to:` the first closeout set, so the second run reads only the work done since. The hooks never write a closed file, so everything after the first closeout is in the transcript, not in the file.

## No file at all

When Step 2 finds no file for this session or its earlier ids, there is no mark: write the summary from the whole session, as Step 2 says. That is the only full re-read. It is also what happens below layout 2, where the hooks write nothing.
