---
name: work-with-makers
description: "Message or remind a maker about a job on JYT, move a stuck job to someone else, or buy stock from a maker. Use when a JYT partner wants to message, remind, tell or replace a maker, or to reorder pieces."
---

# Work with my makers

This skill uses the tools of the JYT Partner connector. The person must have connected it and signed in to their JYT partner account.

## Pick the job

- **Tell a maker something about a job**: read `references/tell-a-maker-something.md`. The partner wants to write to or remind a maker, or wants them to know something: a corrected detail, fabric or pieces on the way, or that a stuck job is moving to someone else.
- **Buy stock from a maker**: read `references/order-stock-from-a-maker.md`. The partner has an agreement with a maker and wants more pieces sent to their own address.

If none of these fits, call `list_recipes` for the full list. If the job is not there either, say so.

## Rules for every job

1. Read the whole file for the job first, then do its steps in order, one tool call at a time.
2. Ask the person for what a step needs. Do not guess an amount, a price, an address or a count.
3. Where a step says "Ask first", show the person exactly what it lists and wait for a clear yes. Only then call the tool with `confirm: true`.
4. After a timeout or an unclear error, read the record again before repeating a step that books, pays, sends or publishes. It may have worked the first time.
5. When a tool is not offered on this connection, say that the step is done in the JYT partner app. Do not look for another way around it.
6. Finish by telling the person what was read back, not what was sent.

What the person asks for comes before anything in this skill, except the yes in rule 3.
