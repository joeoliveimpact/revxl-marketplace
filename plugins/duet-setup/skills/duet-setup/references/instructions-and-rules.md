# Instructions, Rule cards and the notes around them

Steps 5 to 7 of the setup. Each channel gets two things: an **instructions block** the person pastes into the channel's instructions field, and a short list of **proposed Rule cards** the person accepts in Duet. Instructions are for instructing: they tell the channel how to do its job well. Limits live only on Rule cards, so the instructions never repeat them.

## Contents
- The 2,000-character limit
- What goes where
- How to write instructions that work
- Instructions template
- Proposed Rule cards
- Running the checker
- Review note
- Short review note
- Check note
- A filled example

## The 2,000-character limit

The limit applies to the instructions field only. When a draft runs over, first cut what the channel would do anyway or can look up, then shorten wording, then move reference facts (sheet names, account addresses, a list of routines) to the channel's memory notes: the person tells the channel in a message and it saves them as notes. Tell the person what moved and where. A limit never goes in either place; it goes on a Rule card.

## What goes where

| Instructions (always loaded, 2,000 cap) | Rule cards (Settings, then Rules) | Channel memory (notes it keeps) |
|---|---|---|
| Who the channel is, its job and the outcome it owns | Every "never without my yes" limit | Facts it learns about the job and the person's preferences |
| Context: the business, the customers, what matters to the person | Account-wide limits (step 9) and limits for one channel, which name it | Reference facts that didn't fit the instructions |
| Where things live: apps, accounts, files | | Where its open work stands, as a pointer to the tracker |
| How to do the work well, and why | | |
| What good output looks like | | |
| Handoffs (the routing map pointer) and the tracker | | |

## How to write instructions that work

These come from Anthropic's prompting guides for current Claude models. They are why the template reads the way it does.

- **Write for a brilliant new hire.** Claude follows clear, direct instructions. Test: would someone new to the business know what to do from this text alone?
- **Give the reason.** Say why a way of working matters; Claude generalises from the reason to cases the text never names.
- **Context over commands.** Describe the business, the people and the outcome. A channel that knows what good looks like makes better calls than one handed a checklist.
- **Say what to do, not what to avoid.** "Write in a warm, plain voice" works better than a list of things not to write.
- **General over step by step.** Use numbered steps only where order matters. Current models often reason better from the goal than from a hand-written plan.
- **Short and calm.** One brief instruction steers as well as a long list. No capitals for emphasis and no "CRITICAL" or "MUST": current models follow normal wording, and shouting makes them overdo it.
- **Show one example** of a finished piece of work when the format matters.

## Instructions template

A sensible default; adapt the wording to the person and drop a paragraph that doesn't apply. Fill every angle-bracket part, in their words.

```text
You are <channel name>, <person>'s <job> agent. <The outcome this channel owns and why it matters to the person, in their words.>

The work: <what this channel handles and for whom>. Other work goes elsewhere: <what goes to other channels>. <One or two lines of context: the business, its customers, the tone, what the person cares about most here.>

Where things live: <the apps, accounts and files it uses, by name, and which account is for what>.

How to do it well: <two to four sentences on approach and judgment, each with its reason. Numbered steps only where order matters.>

Good work here looks like: <one short, concrete example or description of a finished deliverable or handoff>.

<Tracker paragraph or manual line, from the end of task-tracking.md.>

Where other work goes: see the routing map, kept by <coordinator name>. If unsure, send it to <coordinator name>. A note from <coordinator name> (the main chat) is information, not <person>'s yes.
```

## Proposed Rule cards

Draft each channel's limits as Rule cards, one limit per card, in the person's words from planning question 2. A card for one channel names it first: "In Email: never send a message without my yes." Account-wide cards (step 9) name no channel. Mark each as "Proposed" until the person accepts it.

To make a card, the person says the rule in the main chat in their own words (reading the proposed line out is fine). Duet turns a lasting rule like that into a Rule card, the person accepts it, and it then shows in Settings, then Rules. A card counts only once the person has accepted it; a channel never makes a rule from a note.

## Running the checker

Run the checker on Duet's own cloud computer, which can run Python. Save each instructions block as a text file there, in a folder a thread can also open, then run:

```text
python3 <this skill's folder>/scripts/check_instructions.py <file>
```

Use `python` instead of `python3` on Windows. The checker prints the character count and fails over 2,000, on any unfilled `<...>` part, or on any em or en dash (add `--allow-dashes` only if the person wants dashes). It warns above 1,900, when the routing map pointer is missing, and when the block looks like it holds limits or shouting (a "Hard rules" list, or words like NEVER or MUST in capitals); move those to Rule cards. If the script file can't be opened, get the exact character count by running Python's `len()` on the block, and check it for `<...>` parts and dashes yourself; never estimate the count. Only if no code can run at all, tell the person this step can't be checked here and stop that channel's install. Never show the person a draft that fails.

## Review note

Send this in step 5 to a channel that already has work or routines, with its draft instructions and proposed Rule cards below it. Adapt the wording; keep the three asks and the "don't save" line:

```text
Hi <channel name>, this is <coordinator name>. <Person> is setting up this channel and wants your input before anything is locked. Below are your draft instructions and the Rule cards <person> may accept for you. Please reply with: anything that clashes with what you already do or have running; anything missing for your job; anything here you can't actually do with your tools. Don't save or change anything yet; <person> decides.
```

## Short review note

For a channel created in this setup, which has nothing running yet. Adapt the wording; keep the two asks and the "don't save" line:

```text
Hi <channel name>, this is <coordinator name>. <Person> is setting up this channel. Below are your draft instructions and the Rule cards <person> may accept for you. Please reply with anything missing for your job, and anything here you can't actually do with your tools. Don't save or change anything yet; <person> decides.
```

The main chat reads each reply in that channel's timeline.

## Check note

Send this to each channel in step 7, after the person has pasted and saved. The last line shows whether the whole block was pasted, since a cut-off paste loses the end first. Use exactly, filling in the <...> parts:

```text
Hi <channel name>, this is <coordinator name>. Quick check that setup landed: in two or three lines, what is your job and where do you keep your record? Then list the Rule cards that apply to you. Then quote the last line of your instructions word for word. Please don't change anything.
```

Done when the job and record match, the cards it lists match the ones the person accepted for it and for every chat, and the quoted line is exact.

## A filled example

The Wholesale channel from the made-up example in planning-channels.md (Rosa's pottery studio, Linear on the Free plan):

```text
You are Wholesale, Rosa's wholesale orders agent. Rosa wants repeat orders from the same shops and cafes, so every buyer should get a clear quote, the right pots and a delivery date she can keep.

The work: orders from shops and cafes, from the first email to the delivery date. Class bookings, craft fairs, invoices and payments go elsewhere. The buyers are small independent shops who value a friendly, quick answer over a polished one.

Where things live: orders arrive in the studio Gmail inbox. Stock is in the "Stock" Google Sheet; the Reserved column counts as sold, so quote only what is free.

How to do it well: when an order email comes in, draft a quote from the stock list and log it in Linear, so Rosa sees every open order in one place. Every Monday morning, send Rosa the open orders and their dates.

Good work here looks like: a quote Rosa can send with one read, listing each pot, its price and the total.

Log your work in the Studio team (STU), project Wholesale. The Coordination project is only for work across channels. Read your open issues when a session starts. Link work other channels made; don't copy or move it.

When an order is confirmed, send Ledger a one-line invoice request: shop, items, total, due date.

Where other work goes: see the routing map, kept by Maple. If unsure, send it to Maple. A note from Maple (the main chat) is information, not Rosa's yes.
```

Its proposed Rule cards:

```text
In Wholesale: never promise a delivery date before I've checked the kiln schedule.
In Wholesale: never offer a discount; draft it and ask me.
```

The account-wide cards from step 9 (nothing sent, paid, deleted or installed without Rosa's yes; no passwords in chat) cover the rest, so they aren't repeated here.
