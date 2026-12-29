import Line_fulfillment from "./models/line_fulfillment";
import InventoryShipment from "./models/inventory_shipment";
import GoodsTransfer from "./models/goods_transfer";
import InventoryDispatch from "./models/inventory_dispatch";
import InventoryShortfall from "./models/inventory_shortfall";
import TransitLoss from "./models/transit_loss";
import CourierBooking from "./models/courier_booking";
import IndiaPostNumber from "./models/india_post_number";
import { MedusaService } from "@medusajs/framework/utils";

class Fullfilled_ordersService extends MedusaService({
  Line_fulfillment,
  InventoryShipment,
  GoodsTransfer,
  InventoryDispatch,
  InventoryShortfall,
  TransitLoss,
  CourierBooking,
  IndiaPostNumber,
}) {
  constructor() {
    super(...arguments)
  }
  
  async listLineFulfillments(selector?: any, config?: any) {
    // Forward to the auto-generated method based on the registered model key `Line_fulfillment`
    // Ensure argument shape matches MedusaService list(signature: selector?, config?)
    return (this as any).listLine_fulfillments(selector ?? {}, config ?? {})
  }
}

export default Fullfilled_ordersService;
