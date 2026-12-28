# Partner inventory API (#3062 slice 6)

Partners get Medusa's own inventory API, limited to their stock. The routes
live under `/partners/inventory/*`, use the same shapes and query params as
Medusa admin (`/admin/inventory-items`, `/admin/reservations`,
`/admin/stock-locations`), and write through Medusa's own workflows.

Auth: a partner session or bearer token, the same as every `/partners/*` route.

## What a partner can reach

**On shared JYT**, a partner's locations are:

- the warehouses linked to the partner, and
- the default location of each of their stores.

Two kinds are never theirs:

- pickup-only points (`metadata.partner_location_role = "pickup"`);
- JYT's own core locations (`location_ownership.is_core`), even if one is linked by mistake.

An item is theirs to see when it has stock (a level) at one of their locations.
They only ever see their own levels, and the item's totals add up those levels
alone.

Anything outside that answers **404**, never 403, so a partner can't use the
API to probe for other people's ids. List filters such as `?location_id=` are
narrowed to the partner's locations last, so a filter can only shrink a list,
never widen it.

**On a dedicated store** (`isStoreInstance()`), the server is the partner's
own. Every location and item is open, and none of the JYT checks below apply.
The routes are not on the store profile's 404 list.

## What a partner can't change, even at their own location

| Case | Answer | Why |
|---|---|---|
| Edit or delete an item that is also stocked somewhere that isn't theirs | 400 | JYT fabric sent to a maker is the same item at both ends. Editing it would change JYT's record too. |
| Change, adjust or delete stock at a location where JYT holds stock (a live JYT-materials line or an active earmark) | 400 | That stock is JYT's. It moves through the material flow (send, receive, take back). |
| Edit or delete a reservation that a JYT-materials line or earmark points at | 400 | The same reason. |
| Delete their last level of an item | 400 | Delete the item instead. Otherwise it drops out of their view, orphaned. |
| Adjust below 0, or below what is reserved | 400 | — |

## Routes

### Items

| Method | Path | Body / query |
|---|---|---|
| GET | `/partners/inventory/items` | `q`, `sku`, `id`, `location_id`, `limit` (max 200), `offset`, `order` (`title`, `-created_at`) |
| POST | `/partners/inventory/items` | Medusa item fields plus `location_levels: [{ location_id, stocked_quantity?, incoming_quantity? }]` (at least one of yours) |
| GET | `/partners/inventory/items/:id` | — |
| POST | `/partners/inventory/items/:id` | sku, title, description, material, dimensions, … |
| DELETE | `/partners/inventory/items/:id` | — |

### Levels (by location id, not level id)

| Method | Path | Body |
|---|---|---|
| GET | `/partners/inventory/items/:id/location-levels` | — |
| POST | `/partners/inventory/items/:id/location-levels` | `{ location_id, stocked_quantity?, incoming_quantity? }` |
| POST | `/partners/inventory/items/:id/location-levels/batch` | `{ create?, update?: [{ location_id, … }], delete?: [location_id], force? }` |
| POST | `/partners/inventory/items/:id/location-levels/:locationId` | `{ stocked_quantity?, incoming_quantity? }`, which sets the value |
| DELETE | `/partners/inventory/items/:id/location-levels/:locationId` | Refused while the level still has stock, unless you send `force` via batch |
| POST | `/partners/inventory/items/:id/location-levels/:locationId/adjust` | `{ adjustment: ±n, reason, note? }` |

The adjustment reasons are `count`, `damaged`, `lost`, `found`, `returned`,
`received`, `used` and `other`.

### History

`GET /partners/inventory/adjustments?inventory_item_id=&location_id=&reason=`
returns the partner's own adjustments, newest first. Each row has the stock
before and after.

Medusa itself keeps no stock-movement history. This log only covers changes
made through `/adjust`. Orders, production runs, JYT staff and plain "set
level" writes are not in it.

### Reservations

| Method | Path | Body / query |
|---|---|---|
| GET | `/partners/inventory/reservations` | `inventory_item_id`, `location_id`, `line_item_id`, paging |
| POST | `/partners/inventory/reservations` | `{ inventory_item_id, location_id, quantity, description?, line_item_id?, metadata? }` |
| GET / POST / DELETE | `/partners/inventory/reservations/:id` | Update takes quantity, location, description, metadata |

### Stock locations

| Method | Path | Body |
|---|---|---|
| GET | `/partners/inventory/stock-locations` | `q`, paging |
| GET | `/partners/inventory/stock-locations/:id` | — |
| POST | `/partners/inventory/stock-locations/:id` | `{ name?, address? }` |

To create a warehouse, keep using `POST /partners/warehouses`. It also sets up
the carriers, and it still allows one warehouse per partner.

## Older routes

`/partners/inventory-items*` and `/partners/reservations*` keep working
unchanged for the current portal screens. They are the single-home-location
version: the store default, else the only warehouse.

## Partner MCP tools

| Kind | Tools |
|---|---|
| Read | `list_inventory`, `get_inventory`, `list_inventory_adjustments`, `list_inventory_reservations`, `list_inventory_locations` |
| Write | `create_inventory`, `update_inventory`, `adjust_inventory`, `create_inventory_reservation` |
| Needs `confirm` | `delete_inventory` |

## Code

| What | Where |
|---|---|
| Scope, ownership and JYT-held checks | `apps/backend/src/lib/partner-inventory-scope.ts` |
| Adjust and log, undone together | `apps/backend/src/workflows/inventory/adjust-partner-inventory-level.ts` |
| Adjustment log module | `apps/backend/src/modules/partner_inventory` |
| Routes | `apps/backend/src/api/partners/inventory/` |
| Tests | `integration-tests/http/partner-inventory-full.spec.ts`, `src/lib/__tests__/partner-inventory-scope.unit.spec.ts` |
