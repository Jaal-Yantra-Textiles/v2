# Count in what arrived for a job and send the pieces on

A job is done in stages by different makers. The partner needs to count in material or pieces that arrived for their stage, or send their finished pieces to the next maker.

## Before you start

- Only jobs that came from an accepted estimate have stages.
- A count cannot be taken back. Ask the partner what they actually counted. A courier's 'Delivered' is not a count.

## Steps

1. `list_production_runs`: Find the job.
2. `get_run_stage`: See what the stage is waiting on, what is on its way in, what was already sent on, and who the next maker is.
   - Needs: The job id.
3. `confirm_material_received`: Count in material that was sent for this job.
   - Only if: get_run_stage shows material on its way in and it has arrived.
   - Needs: The transfer id (from get_run_stage). What the partner counted, if it is not everything that was sent.
   - Ask first: Show the material and the count. Say that this puts the stock in the maker's warehouse and sets it aside for this job.
4. `confirm_pieces_received`: Count in the pieces that came from the earlier stage.
   - Only if: get_run_stage shows pieces on their way in and they have arrived.
   - Needs: The transfer id (from get_run_stage). What the partner counted, if it is not everything that was sent.
   - Ask first: Show the count. Say that it cannot be taken back and that it can start this stage's job.
5. `send_pieces_to_next_stage`: Send this stage's finished pieces to the next maker. They always go to that maker's own warehouse.
   - Only if: This stage's pieces are finished and get_run_stage shows a next stage.
   - Needs: How many pieces, if not the whole job. Whether to book our courier (then also the parcel weight and size) or hand them over.
   - Ask first: Show how many pieces, the next maker, and courier or hand delivery. Say that this tells the next maker and can book a real courier pickup.
6. `get_run_stage`: Read the stage back and check the count or the hand-on is there.

## Done when

get_run_stage shows what arrived as counted in, or the pieces as sent on to the next maker.
