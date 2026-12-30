# Get one of my designs made by other makers

The partner owns a design and wants other makers to make it: pick the fabric, ask makers for a price stage by stage, choose a maker, and get material to them.

## Before you start

- This is for partners on the producer plan. If search_makers answers producer:false, stop and tell the partner.
- Know which design it is, how many pieces, and which kinds of work it needs, in order (for example stitching, then hand embroidery).
- Asking makers for a price sends them a message at once. It cannot be taken back, so agree the wording with the partner first.

## Steps

1. `list_designs`: Find the design the partner means.
   - Needs: The design's name, or enough words to search for it.
2. `get_design`: Read the design's details so the ask to makers matches it.
   - Needs: The design id from list_designs.
3. `list_jyt_materials`: See which JYT fabric is on offer, its price, how much is free and the smallest amount that can be taken.
   - Only if: The partner wants to use fabric from JYT.
4. `attach_jyt_material`: Set aside the JYT fabric for this design.
   - Only if: The partner wants to use fabric from JYT.
   - Needs: Which fabric (from list_jyt_materials). The real amount the job needs, in the fabric's own unit. Ask the partner. Do not just use the smallest amount allowed.
   - Ask first: Show the fabric, the amount and the price. Say that this holds the fabric for a few days and opens a bill to pay, unless their account takes fabric on account.
5. `search_makers`: Find makers who do the first kind of work, with their own rates and sample photos.
   - Needs: The kind of work (technique), and the number of pieces.
6. `get_maker`: Look at one maker's rates and samples before asking them.
   - Needs: A maker id from search_makers.
7. `create_estimate_request`: Ask up to 5 makers for a price for the first stage of the work.
   - Needs: The design id and the maker ids. The kind of work and the number of pieces. These two cannot be changed later. As much as is known about material, size, the look, how intricate it is and the finishes. A bare ask gets a guessed price.
   - Ask first: Show exactly what will be asked and which makers will get it. Say that each maker gets a notification and a WhatsApp message at once, and that it cannot be recalled.
8. `create_estimate_request`: Ask makers for a price for the next stage. Give after_request_id, the id of the earlier stage's request, so this maker's job waits for the earlier maker's pieces. Repeat for each later stage.
   - Only if: The work has more than one stage.
   - Needs: The request id of the earlier stage. The kind of work and the number of pieces for this stage, and the makers to ask.
   - Ask first: Show exactly what will be asked, which makers will get it, and which stage it comes after. Say that the makers are messaged at once and it cannot be recalled.
9. `list_estimate_requests`: Read the plan back and see which makers have sent a price. Makers answer in their own time, so this may need checking again later.
   - Needs: The design id.
10. `get_finished_design_price`: Read one price for the finished design with each maker: fabric and making together, the price per piece, and what is due now.
   - Needs: The design id.
11. `accept_estimate`: Take one maker's price for a stage. Do this once for each stage. For the first stage, the design's unpaid fabric can go on the same bill, so there is one payment.
   - Needs: The request id and the id of the maker's estimate (from list_estimate_requests). Whether to pay for the fabric on the same bill, and the ids of that fabric (from get_finished_design_price). Whether the partner pays a deposit now (50% unless they say otherwise) or all of it now.
   - Ask first: Show the maker, their price and how the partner will pay. Say that this commits them to that price and opens a bill they pay JYT, and that the maker gets the job once the money is in. With fabric on the bill, say that all of the fabric is due now, and that fabric from another partner goes straight to this maker.
12. `list_estimate_requests`: Read back the accepted estimate, the bill and the job for each stage. The job only reaches the maker once the money is in.
13. `set_jyt_material_maker`: Name the maker the JYT fabric goes to. If the fabric is paid for or on account, a transfer to that maker's warehouse starts at once.
   - Only if: JYT fabric was set aside for this design and no maker is named on it yet.
   - Needs: The fabric line id (from list_design_jyt_materials) and the maker's partner id.
   - Ask first: Show the fabric line and the maker. Say that this starts moving the fabric to that maker, and that the maker cannot be changed here afterwards.
14. `send_material_to_maker`: Send the partner's own material from their warehouse to the maker working the job.
   - Only if: The partner is supplying their own material, and that material is already on the design.
   - Needs: The maker's job id (from list_estimate_requests), the material and how much. Whether to book our courier or hand it over themselves.
   - Ask first: Show the material, the amount, the maker, and courier or hand delivery. Say that this moves their stock and can book a real courier pickup.
15. `get_run_stage`: Follow a stage: what it is waiting on, what is on its way in, and which stage and maker come next.
   - Needs: The job id of the stage.

## Done when

Every stage has an accepted estimate, the bill for it is paid, the fabric or material is on its way to the maker, and get_run_stage shows nothing the partner still has to do.
