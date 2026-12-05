/**
 * API: /admin/inventory-orders
 *
 * POST /admin/inventory-orders
 * - Description: Create a new inventory order via the createInventoryOrderWorkflow.
 * - Permissions: Admin
 * - Request Body (application/json): see createInventoryOrdersSchema (validators.ts)
 *   Example:
 *   {
 *     "order_lines": [
 *       { "inventory_item_id": "iitem_FABRIC_A", "quantity": 200, "price": 4.5 },
 *       { "inventory_item_id": "iitem_TRIM_B", "quantity": 50, "price": 1.25 }
 *     ],
 *     "quantity": 250,
 *     "total_price": 962.5,
 *     "status": "Pending",
 *     "order_date": "2026-01-14T00:00:00.000Z",
 *     "expected_delivery_date": "2026-02-15T00:00:00.000Z",
 *     "shipping_address": { "city": "Delhi", "country_code": "in" },
 *     "stock_location_id": "sloc_warehouse",
 *     "is_sample": false
 *   }
 * - Success (201):
 *   Content-Type: application/json
 *   Example:
 *   {
 *     "inventoryOrder": {
 *       "id": "inv_order_abc123",
 *       "status": "Pending",
 *       "quantity": 250,
 *       "total_price": 962.5,
 *       "orderlines": [
 *         { "id": "...", "inventory_id": "iitem_FABRIC_A", "quantity": 200, "price": 4.5 },
 *         { "id": "...", "inventory_id": "iitem_TRIM_B", "quantity": 50, "price": 1.25 }
 *       ],
 *       "expected_delivery_date": "2026-02-15T00:00:00.000Z",
 *       "created_at": "2026-01-14T12:00:00.000Z"
 *     }
 *   }
 * - Errors:
 *   - 400 / INVALID_DATA: validation errors from validators
 *   - 409 / CONFLICT: business constraints
 *
 * Example curl:
 * curl -X POST "https://api.example.com/admin/inventory-orders" \
 *   -H "Authorization: Bearer <ADMIN_TOKEN>" \
 *   -H "Content-Type: application/json" \
 *   -d '{ "order_lines":[{"inventory_item_id":"iitem_FABRIC_A","quantity":200,"price":4.5}], "quantity":200, "total_price":900, "status":"Pending", "order_date":"2026-01-14T00:00:00.000Z", "expected_delivery_date":"2026-02-15T00:00:00.000Z", "shipping_address":{"city":"Delhi","country_code":"in"}, "stock_location_id":"sloc_warehouse" }'
 *
 * --------------------------------------------------------------------------
 *
 * GET /admin/inventory-orders
 * - Description: List inventory orders using filters, pagination and ordering. Uses listInventoryOrdersWorkflow.
 * - Permissions: Admin
 * - Query Parameters (see listInventoryOrdersQuerySchema):
 *   - q (string)         : text search / id
 *   - shipment_status (string): only orders with a shipment in this status
 *                          (e.g. "booking_pending" = India Post request waiting)
 *   - status (string)    : one of INVENTORY_ORDER_STATUS (e.g. "Pending", "Processing", "Partial", "Delivered", "Cancelled")
 *   - quantity (number)  : exact quantity filter
 *   - total_price (number): exact total price filter
 *   - expected_delivery_date (ISO date)
 *   - order_date (ISO date)
 *   - order (string)     : "created_at:desc" or "total_price:asc" (parsed by parseOrderParam)
 *   - offset (number)    : pagination offset (default 0)
 *   - limit (number)     : pagination limit (default 20, max 100)
 * - Success (200):
 *   Content-Type: application/json
 *   Example:
 *   {
 *     "inventory_orders": [
 *       {
 *         "id": "invord_abc123",
 *         "supplier_id": "sup_123",
 *         "status": "pending",
 *         "items": [ { "sku":"FABRIC_A", "quantity":200, "unit_price":4.5 } ],
 *         "total_price": 900.0,
 *         "expected_delivery_date": "2026-02-15T00:00:00.000Z",
 *         "created_at": "2026-01-12T10:00:00.000Z"
 *       }
 *     ],
 *     "count": 1,
 *     "offset": 0,
 *     "limit": 50
 *   }
 * - Errors:
 *   - 400 / INVALID_DATA: invalid query values
 *
 * Example curl:
 * curl -X GET "https://api.example.com/admin/inventory-orders?status=pending&limit=20&order=created_at:desc" \
 *   -H "Authorization: Bearer <ADMIN_TOKEN>"
 */
import {
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { createInventoryOrderWorkflow } from "../../../workflows/inventory_orders/create-inventory-orders";
import { CreateInventoryOrder, ListInventoryOrdersQuery, listInventoryOrdersQuerySchema } from "./validators";
import { parseOrderParam, refetchInventoryOrder } from "./helpers";
import { listInventoryOrdersWorkflow } from "../../../workflows/inventory_orders/list-inventory-orders";
import { InventoryOrderStatus } from "../../../modules/inventory_orders/constants";
import {
  intersectOrderIdFilter,
  resolveOrderIdsByShipmentStatus,
} from "./shipment-status-filter";

export const POST = async (
  req: MedusaRequest<CreateInventoryOrder>,
  res: MedusaResponse,
) => {
  const { result, errors } = await createInventoryOrderWorkflow(req.scope).run({
    input: {
     ...req.validatedBody
    },
  });

  if (errors.length > 0) {
    const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`Error reported at ${JSON.stringify(errors)}`);
    throw errors;
  }

  const inventoryOrder = await refetchInventoryOrder(
    result.order.id,
    req.scope,
  );

  res.status(201).json( { inventoryOrder } );
};

export const GET = async (
  req: MedusaRequest<ListInventoryOrdersQuery>,
  res: MedusaResponse,
) => {
  // Validate and parse query params
  const query = req.validatedQuery;
  // Prepare workflow input
  const filters = {
    status: query.status as InventoryOrderStatus,
    quantity: query.quantity as number,
    total_price: query.total_price as number,
    expected_delivery_date: query.expected_delivery_date as Date,
    order_date: query.order_date as Date,
    id: query.q as string | string[]
    // Add more fields as needed
  };
  const pagination = {
    offset: query.offset as number,
    limit: query.limit as number,
  };

  // `shipment_status=booking_pending` → only orders with such a shipment (an
  // India Post request waiting for the team). Resolved to ids up front.
  if (query.shipment_status) {
    const orderIds = intersectOrderIdFilter(
      await resolveOrderIdsByShipmentStatus(req.scope, String(query.shipment_status)),
      (query.q as string | undefined) || undefined
    );
    if (!orderIds.length) {
      return res.status(200).json({
        inventory_orders: [],
        count: 0,
        offset: pagination.offset,
        limit: pagination.limit,
      });
    }
    filters.id = orderIds;
  }

  const findConfig = {
    order: parseOrderParam(query.order),
    // Add more FindConfig options as needed
  };

  // Call the workflow
  const { result, errors } = await listInventoryOrdersWorkflow(req.scope).run({
    input: {
      // `id` may be a list (shipment_status filter) — the service takes `$in`.
      filters: filters as any,
      pagination,
      findConfig
    }
  });

  if (errors.length > 0) {
    throw errors;
  }

  // #403 (slice 4): attach each row's unified work-status (best-effort) so the
  // Inventory Orders list can render a Work-status column, mirroring the admin
  // order LIST. The sidecar rides on the linked order, not the inventory order,
  // so resolve it via a single query.graph over the returned ids and merge.
  const rows = (result.inventoryOrders ?? []) as any[];
  try {
    const ids = rows.map((r) => r.id).filter(Boolean);
    if (ids.length) {
      const graph: any = req.scope.resolve(ContainerRegistrationKeys.QUERY);
      const { data } = await graph.graph({
        entity: "inventory_orders",
        fields: [
          "id",
          "order.unified_order_status.partner_status",
          // Partner name + order lines for the list table (#1737 follow-up): the
          // "Order ID" column was replaced with the partner name, whose line
          // details ride in a tooltip. Both reach through links (partner via
          // partner-inventory-order, lines via orderlines.*), so resolve them
          // here and attach, mirroring unified_order_status below.
          "partner.id",
          "partner.name",
          "orderlines.*",
          "orderlines.inventory_items.*",
        ],
        filters: { id: ids },
      });
      const byId = new Map<string, any>((data ?? []).map((io: any) => [io.id, io]));
      for (const row of rows) {
        const io = byId.get(row.id);
        if (!io) continue;
        if (io.order?.unified_order_status) {
          row.unified_order_status = io.order.unified_order_status;
        }
        if (io.partner) {
          row.partner = io.partner;
        }
        if (io.orderlines) {
          row.order_lines = io.orderlines;
        }
      }
    }
  } catch {
    // leave rows as-is; the columns fall back to "—"
  }

  res.status(200).json({
    inventory_orders: rows,
    count: result.count,
    offset: pagination.offset,
    limit: pagination.limit,
  });
};


