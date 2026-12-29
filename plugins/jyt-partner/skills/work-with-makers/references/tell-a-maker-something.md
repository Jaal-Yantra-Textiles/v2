# Tell a maker something about a job

The partner wants to write to or remind a maker, or wants them to know something: a corrected detail, fabric or pieces on the way, or that a stuck job is moving to someone else.

## Before you start

- Some news has its own step: a corrected ask, material or pieces on the way, or a job moving to someone else. That step tells the maker by itself, so do not also send a message.
- Anything else is a message or a reminder in the partner's own words. A message changes nothing on the job: not the date, the price or the pieces.
- Do only the one step that fits the news.
- The words the maker reads are the ones in the step. Show them to the partner first.

## Steps

1. `list_estimate_requests`: Find the design's jobs, who has each one, and whether a price is still being asked for.
   - Needs: The design, from list_designs.
   - Send: `designId`
   - Use next: The request id and the job (run) id are used below.
2. `list_work_messages`: Read what was already said, and whether a message or a reminder can go now.
   - Only if: The partner wants to send a message or a reminder.
   - Needs: about_type `production_run` with the job id, `design_inquiry` with the request id, or `maker_order` with a stock order id from list_maker_stock_orders.
   - Send: `about_type`, `about_id`
   - Use next: `can_message` and `can_remind` say if it can go, and why not.
3. `message_maker`: Send the message or the reminder.
   - Only if: No other step here fits the news.
   - Needs: The words. Offer a short draft in the maker's language, with the design name and one clear question.
   - Send: `about_type`, `about_id`, `kind`, `text`
   - Ask first: Show the maker's name, the design or order, and the exact text. Say that it goes at once and cannot be recalled. Ask again for every message.
   - Use next: Tell the partner `delivery.summary` as it is. Do not say it was delivered or read.
   - If refused: It says why: the job has ended, today's limit is reached, JYT paused reminders, or the text has a link, a phone number or a payment id. Do not reword it to get around that.
4. `amend_estimate_request`: The details of the ask were wrong or incomplete.
   - Only if: No maker has sent a price on it yet.
   - Needs: The request id and the corrected details.
   - Ask first: Show what will change. Say that each maker asked gets a notice that the ask changed.
5. `send_material_to_maker`: The partner's own material is going to the maker. The maker is told it is on its way.
   - Only if: The partner is sending their own material for the job.
   - Needs: The job id, the material, how much, and courier or by hand.
   - Ask first: Show the material, the amount and the maker. Say that this moves stock and can book a real courier.
6. `send_pieces_to_next_stage`: Finished pieces are going to the next maker. That maker is told.
   - Only if: The partner made a stage and its pieces are finished.
   - Needs: The job id, how many pieces, and courier or by hand.
   - Ask first: Show the pieces and the next maker. Say that the maker is told and a real courier can be booked.
7. `swap_job_maker`: The job has not moved for 10 days and the partner wants someone else to finish it. Both makers are told.
   - Only if: The maker has made no progress for 10 days.
   - Needs: The job id, the new maker's id (from search_makers), and the reason.
   - Send: `id`, `new_maker_id`, `reason`
   - Ask first: Show the old maker, the new maker and the reason. Say that both are messaged, and the first maker keeps the pay for pieces already made.
   - If refused: It says how long is left before a job can be moved.
8. `list_estimate_requests`: Read the job back and check the change is there.
   - Send: `designId`

## Done when

The one step that fits was done and shows on the job or in list_work_messages, or the partner was told plainly that nothing was sent.
