---
name: make-a-design
description: "Create a clothing or textile design in JYT with sizes, colours, materials and cost, ask makers for prices, choose one, and fix a request or a fabric amount. Use when a JYT partner wants a new design, a cost, or someone to make their design."
---

# Make a design and get it made

This skill uses the tools of the JYT Partner connector. The person must have connected it and signed in to their JYT partner account.

## Pick the job

- **Make a new design, from the idea to what it costs**: read `references/create-a-design.md`. The partner has an idea or photos and wants it as a design with sizes, colours, materials and a cost. For getting it made by others afterwards, follow get_a_design_made.
- **Get one of my designs made by other makers**: read `references/get-a-design-made.md`. The partner owns a design and wants other makers to make it: pick the fabric, ask makers for a price stage by stage, choose a maker, and get material to them.
- **Fix a price request I already sent to makers**: read `references/fix-a-sent-estimate-request.md`. The partner sent makers a request for a price and left something out or got it wrong: the look, material, size, how intricate, finishes, the note or the photos.
- **Change how much JYT fabric is set aside for a design**: read `references/change-fabric-amount.md`. The partner set aside JYT fabric for a design and the amount is wrong.

If none of these fits, call `list_recipes` for the full list. If the job is not there either, say so.

## Rules for every job

1. Read the whole file for the job first, then do its steps in order, one tool call at a time.
2. Ask the person for what a step needs. Do not guess an amount, a price, an address or a count.
3. Where a step says "Ask first", show the person exactly what it lists and wait for a clear yes. Only then call the tool with `confirm: true`.
4. After a timeout or an unclear error, read the record again before repeating a step that books, pays, sends or publishes. It may have worked the first time.
5. When a tool is not offered on this connection, say that the step is done in the JYT partner app. Do not look for another way around it.
6. Finish by telling the person what was read back, not what was sent.

What the person asks for comes before anything in this skill, except the yes in rule 3.
