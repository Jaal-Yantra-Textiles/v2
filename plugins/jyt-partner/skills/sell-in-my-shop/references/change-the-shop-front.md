# Change how my shop looks, safely

The partner wants to change their shop's front page, header, footer, colours or words.

## Before you start

- Every change is saved as a draft first. The live shop changes only in the publish step.
- One idea at a time. Small changes are easy to check and to undo.

## Steps

1. `get_storefront_shell`: Read the shop as it is, with the id of every block.
   - Use next: `latest_version` is based_on in the next step. Remember which version is live, to go back to.
2. `describe_storefront_shell`: Read which blocks, settings and operations are allowed.
   - Send: `elements`
3. `apply_storefront_shell_ops`: Try the change with preview: true. Nothing is saved.
   - Needs: What to change, in the partner's words.
   - Send: `based_on`, `ops`, `preview`
   - If refused: It names the operation and the field. Correct only that and send the whole list again.
4. `apply_storefront_shell_ops`: Save the same change as a draft, without preview.
   - Send: `based_on`, `ops`, `note`
   - Use next: The new version number is `version` for the publish step.
   - If refused: If the shop changed in the meantime, read get_storefront_shell again and use its newest version.
5. `publish_storefront_shell`: Make the draft the live shop.
   - Only if: The partner said to publish it.
   - Send: `version`
   - Ask first: Say in plain words what changes, and name anything in `not_drawn_yet`. Say that every visitor sees it at once.
6. `get_storefront_shell`: Read the live version back.

## Done when

get_storefront_shell shows the new version as live, or as a draft if the partner chose to wait. To undo, use restore_storefront_shell_version with the earlier version, then publish again.
