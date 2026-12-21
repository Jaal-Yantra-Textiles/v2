/**
 * GET /admin/inventory-orders/:id/shiprocket-rates
 *
 * List Shiprocket courier options (rate / ETA / recommended) for an inventory
 * order's stock-movement shipment, so the admin can pick a courier before
 * creating the shipment. Mirrors the partner route; origin = from-location
 * pickup, destination = to-location. Optional
 * `?weight_grams=&length=&breadth=&height=` refine the quote;
 * `?pickup_stock_location_id=` quotes from an explicitly chosen ship-from
 * location (matching the shipment modal's pickup override).
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getShiprocketRatesForInventoryOrder } from "../../../../../workflows/inventory_orders/shiprocket-rates";
import { wantsLaneBlock } from "../../../../../lib/carrier-b2b-options";

const num = (v: unknown): number | undefined => {
  const n = v != null ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const orderId = req.params.id;

  const length = num(req.query.length);
  const breadth = num(req.query.breadth);
  const height = num(req.query.height);
  const dimensionsCm =
    length || breadth || height ? { length, breadth, height } : undefined;

  const carrierRaw = req.query.carrier;
  const carrier =
    typeof carrierRaw === "string" && carrierRaw ? carrierRaw : undefined;

  const pickupStockLocationId =
    typeof req.query.pickup_stock_location_id === "string" &&
    req.query.pickup_stock_location_id
      ? req.query.pickup_stock_location_id
      : undefined;

  const result = await getShiprocketRatesForInventoryOrder(req.scope, {
    orderId,
    carrier,
    pickupStockLocationId,
    weightGrams: num(req.query.weight_grams),
    dimensionsCm,
    // #2949, opt-in: `?include_lane=1` adds the lane and the B2B options.
    includeLane: wantsLaneBlock(req.query.include_lane),
    // #2949, optional: quote Delhivery B2B with the booking's own choices.
    codAmount: num(req.query.cod_amount),
    insurance: wantsLaneBlock(req.query.insurance),
    declaredValue: num(req.query.declared_value),
  });

  res.status(200).json(result);
};
