---
name: work-as-a-maker
description: "Work through a production job on JYT: answer whether it can be made, accept it, record material and counts, pass pieces on, and ask for payment. Use when a maker talks about a job, an inquiry, a count, material received, or being paid."
---

# Do the work and get paid

This skill uses the tools of the JYT Partner connector. The person must have connected it and signed in to their JYT partner account.

## Pick the job

- **Answer a designer who asked if I can make something**: read `references/answer-a-can-you-make-this-question.md`. The partner was asked whether they can make a design, and wants to answer the questions and send their reply.
- **Do a job I was given, from yes to finished**: read `references/do-a-job-as-a-maker.md`. The partner was given a job (a production run) and wants to accept it, record the material used, and close it with the count and the price.
- **Count in what arrived for a job and send the pieces on**: read `references/pass-work-to-the-next-stage.md`. A job is done in stages by different makers. The partner needs to count in material or pieces that arrived for their stage, or send their finished pieces to the next maker.
- **Ask JYT to pay me**: read `references/get-paid.md`. The partner finished work or delivered goods and wants to be paid, or asks what they are still owed.

If none of these fits, call `list_recipes` for the full list. If the job is not there either, say so.

## Rules for every job

1. Read the whole file for the job first, then do its steps in order, one tool call at a time.
2. Ask the person for what a step needs. Do not guess an amount, a price, an address or a count.
3. Where a step says "Ask first", show the person exactly what it lists and wait for a clear yes. Only then call the tool with `confirm: true`.
4. After a timeout or an unclear error, read the record again before repeating a step that books, pays, sends or publishes. It may have worked the first time.
5. When a tool is not offered on this connection, say that the step is done in the JYT partner app. Do not look for another way around it.
6. Finish by telling the person what was read back, not what was sent.

What the person asks for comes before anything in this skill, except the yes in rule 3.
