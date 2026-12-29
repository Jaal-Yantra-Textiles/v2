# Tell a maker something about a job

The partner wants a maker to know something: a corrected detail, fabric or pieces on the way, or that a stuck job is moving to someone else.

## Before you start

- JYT messages makers when something happens on the job. There is no way to send a maker a free message, a reminder or a change of date from here. If the news fits none of these steps, say so, and do not pretend it was sent.
- Do only the one step that fits the news.
- The words the maker reads are the ones in the step. Show them to the partner first.

## Steps

1. `list_estimate_requests`: Find the design's jobs, who has each one, and whether a price is still being asked for.
   - Needs: The design, from list_designs.
   - Send: `designId`
   - Use next: The request id and the job (run) id are used below.
2. `amend_estimate_request`: The details of the ask were wrong or incomplete.
   - Only if: No maker has sent a price on it yet.
   - Needs: The request id and the corrected details.
   - Ask first: Show what will change. Say that each maker asked gets a notice that the ask changed.
3. `send_material_to_maker`: The partner's own material is going to the maker. The maker is told it is on its way.
   - Only if: The partner is sending their own material for the job.
   - Needs: The job id, the material, how much, and courier or by hand.
   - Ask first: Show the material, the amount and the maker. Say that this moves stock and can book a real courier.
4. `send_pieces_to_next_stage`: Finished pieces are going to the next maker. That maker is told.
   - Only if: The partner made a stage and its pieces are finished.
   - Needs: The job id, how many pieces, and courier or by hand.
   - Ask first: Show the pieces and the next maker. Say that the maker is told and a real courier can be booked.
5. `swap_job_maker`: The job has not moved for 10 days and the partner wants someone else to finish it. Both makers are told.
   - Only if: The maker has made no progress for 10 days.
   - Needs: The job id, the new maker's id (from search_makers), and the reason.
   - Send: `id`, `new_maker_id`, `reason`
   - Ask first: Show the old maker, the new maker and the reason. Say that both are messaged, and the first maker keeps the pay for pieces already made.
   - If refused: It says how long is left before a job can be moved.
6. `list_estimate_requests`: Read the job back and check the change is there.
   - Send: `designId`

## Done when

The one step that fits was done and shows on the job, or the partner was told plainly that nothing was sent.
