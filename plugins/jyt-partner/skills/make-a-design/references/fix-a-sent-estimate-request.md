# Fix a price request I already sent to makers

The partner sent makers a request for a price and left something out or got it wrong: the look, material, size, how intricate, finishes, the note or the photos.

## Before you start

- This works only while no maker has sent a price on that request.
- The kind of work and the number of pieces cannot be changed. For those, send a new request with create_estimate_request.

## Steps

1. `list_estimate_requests`: Find the request, see what was asked, and check that no maker has sent a price yet.
   - Needs: The design id.
2. `amend_estimate_request`: Fill in or correct the details. A field left out stays as it was.
   - Needs: The request id. The new details, in the partner's own words.
   - Ask first: Show what will change. Say that each maker asked gets a notice in the app that the ask changed.
3. `list_estimate_requests`: Read the request back and check the change is there.

## Done when

list_estimate_requests shows the request with the corrected details.
