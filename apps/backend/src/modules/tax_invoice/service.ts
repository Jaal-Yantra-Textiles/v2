import { MedusaService } from "@medusajs/framework/utils"
import HandmadeShawlMark from "./models/handmade-shawl-mark"
import OrderSellerMark from "./models/order-seller-mark"
import TaxInvoice from "./models/tax-invoice"

class TaxInvoiceService extends MedusaService({
  TaxInvoice,
  HandmadeShawlMark,
  OrderSellerMark,
}) {
  constructor() {
    super(...arguments)
  }
}

export default TaxInvoiceService
