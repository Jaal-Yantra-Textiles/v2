# Partner media library API (#3062 slice 5)

A partner's own library of files, with the same idea as the admin media API (`/admin/medias`) but scoped to one partner.

- **Shared JYT:** every route sees only the caller's rows.
- **Dedicated store:** the same routes run on the store's own server, where its partner is the only owner. `media` and `media-folders` are not on the store-profile 404 list (`lib/instance-profile.ts`), so they are served there.

## Ownership

- `media_file.partner_id` and `folder.partner_id` are typed columns. Null means a JYT/admin file.
- A row without the caller's id answers **404**, the same as a missing row, so nothing leaks.
- List filters are built by `partnerMediaFilters()` (`src/lib/partner-media.ts`). The caller's `partner_id` is applied last and can never be widened by a query value.
- Files partners uploaded before this change through their own routes (store media, capability photos, assistant attachments) are backfilled from `metadata.uploaded_by_partner_id` by `Migration20261227210500`. From now on those routes write the column directly (`uploadAndOrganizeMediaWorkflow` `partnerId`).
- Uploads into an admin folder shared with a partner (`/partners/shared-folders/*`) stay admin's.

## Uploading

1. Upload the bytes with the existing routes: `POST /partners/medias/uploads/initiate`, `parts`, `complete` (multipart, S3/R2).
2. File the returned address in the library with `POST /partners/media`.

## Routes

| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/partners/media` | `q, folder_id ('root' = no folder), file_type, created_after, created_before, attached_to (design:<id> / production_run:<id> / product:<id>), limit (≤200), offset` | `{ media_files, count, offset, limit }`, newest first |
| POST | `/partners/media` | `url, name, mime_type, size` + optional `title, description, alt_text, caption, tags[], folder_id, width, height` | 201 `{ media_file }`. `folder_id` must be the caller's |
| GET | `/partners/media/:id` | | `{ media_file, attachments }` |
| POST | `/partners/media/:id` | `title, description, alt_text, caption, tags[]` (strict) | edit |
| DELETE | `/partners/media/:id` | | 400 while attached anywhere: detach first |
| POST | `/partners/media/:id/move` | `folder_id` (or null) | the folder must be the caller's |
| POST | `/partners/media/:id/attach` | `target_type (design / production_run / product), target_id, store_id (products), is_thumbnail` | 201 new, 200 already attached |
| POST | `/partners/media/:id/detach` | `target_type, target_id` | removes the URL from the target |
| GET | `/partners/media-folders` | | `{ folders, count }`, flat; `parent_folder_id` gives the tree |
| POST | `/partners/media-folders` | `name, description, parent_folder_id` | `path` and `level` follow the parent |
| GET | `/partners/media-folders/:folderId` | | `{ folder, media_files, child_folders }` |
| POST | `/partners/media-folders/:folderId` | `name, description` (strict) | |
| DELETE | `/partners/media-folders/:folderId` | | only when empty |

## Attach targets

| Target | Who may attach | Where the URL goes |
|---|---|---|
| design | The owner (`owner_partner_id`), or a partner the design is assigned to (`design_partners_link`) | `design.media_files`. With `is_thumbnail`, also `thumbnail_url` |
| production_run | The run's `partner_id`, while the run is not completed or cancelled | the run's design `media_files` |
| product | A product sold in the caller's store (`store_id`, checked with `validatePartnerStoreAccess` and `assertStoreOwnsProduct`) | product `images`. With `is_thumbnail`, also `thumbnail` |

- Attach and detach run as one Medusa workflow (`workflows/media/partner-media-attachment.ts`) with two steps: the `media_attachment` row and the target's media list. Each step has an undo, so a failure leaves neither half written.
- The `media_attachment` row is what blocks a delete.

## Partner MCP tools

- **Reads:** `list_media`, `get_media`, `list_media_folders`, `get_media_folder`.
- **Writes:** `add_media_to_library`, `update_media`, `move_media`, `attach_media`, `detach_media`, `create_media_folder`, `update_media_folder`.
- **Sensitive (confirm required):** `delete_media`, `delete_media_folder`.
- Writes forward only their `bodyParams`.

## Not covered yet

- Storefront-page attach. The storefront shell already reads the store's library images through `/partners/storefront/shell/media`.
- Attachments made before this change through the old per-design attach routes have no `media_attachment` row, so they don't block a delete.
- Deleting does not remove the object from storage, which matches admin.
