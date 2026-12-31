import {
  MedusaService,
  MedusaError,
  InjectTransactionManager,
  MedusaContext,
} from "@medusajs/framework/utils";

import InventoryOrder from "./models/order";
import OrderLine from "./models/orderline";
import InventoryOrderActivity from "./models/inventory-order-activity";
import OrderCharge from "./models/order-charge";
import OrderChange from "./models/order-change";
import PurchaseBill from "./models/purchase-bill";
import PurchaseBillPayment from "./models/purchase-bill-payment";
import QualityCheck from "./models/quality-check";
import PurchaseBillAdjustment from "./models/purchase-bill-adjustment";
import PurchaseBillJob from "./models/purchase-bill-job";
import PurchaseBillJobCheck from "./models/purchase-bill-job-check";
import PurchaseBillCourier from "./models/purchase-bill-courier";
import PurchaseBillMaterial from "./models/purchase-bill-material";
import MaterialEarmark from "./models/material-earmark";
import MaterialAsk from "./models/material-ask";
import PartnerOrderLink from "./models/partner-order-link";
import type { InventoryOrderInputStatus } from "./constants";

import { InferTypeOf, Context } from "@medusajs/framework/types"
import {
  buildOrderLinePayloads,
  buildInventoryLineLinkPairs,
  buildInventoryLineVariantPairs,
} from "./lib/create-helpers";
export type OrderLinesResponse = InferTypeOf<typeof OrderLine>[]

interface CreateInventoryOrder {
  quantity: number;
  total_price: number;
  currency_code?: string;
  status: InventoryOrderInputStatus;
  expected_delivery_date: Date | undefined;
  order_date: Date | undefined;
  metadata?: Record<string, unknown>;
  shipping_address: Record<string, unknown>;
  is_sample: boolean;
  /**
   * Order-level tax entered at create time. Written as an `inventory_order_charge`
   * of type `tax` in the same transaction, so it raises the payable ceiling via
   * the existing `order-charges` fold (never folded into `total_price`).
   */
  tax_amount?: number;
}

interface CreateOrderLine {
  inventory_id: string;
  quantity: number;
  price: number;
  metadata?: Record<string, unknown>;
  // #817 S2 — denormalized color identity, resolved by the create step.
  color?: string | null;
  material_name?: string | null;
  raw_material_id?: string | null;
  // Per-unit extra charge on top of `price` (colour job, finishing, …).
  extra_cost?: number | null;
}

class InventoryOrderService extends MedusaService({
  InventoryOrder,
  OrderLine,
  InventoryOrderActivity,
  OrderCharge,
  OrderChange,
  PurchaseBill,
  PurchaseBillPayment,
  QualityCheck,
  PurchaseBillAdjustment,
  PurchaseBillJob,
  PurchaseBillJobCheck,
  PurchaseBillCourier,
  PurchaseBillMaterial,
  MaterialEarmark,
  MaterialAsk,
  PartnerOrderLink,
}) {
  constructor() {
    super(...arguments)
  }

  async listInventoryOrderLines(...args) {
    return this.listOrderLines(...args)
  }

  async listAndCountInventoryOrderLines(...args) {
    return this.listAndCountOrderLines(...args)
  }

  
  /**
   * Create an inventory order together with its lines, atomically (#778 C3).
   *
   * `@InjectTransactionManager` wraps the whole method in a single module
   * transaction; the shared context is threaded into the auto-generated
   * `createInventoryOrders` / `createOrderLines` calls so they enlist in it.
   * Either the order and ALL its lines commit, or nothing does — replacing the
   * previous behaviour that created the order, then created lines in a loop that
   * swallowed per-line failures and returned a partial `orderLines` (which the
   * linking step then zipped against the full input by index, mis-linking the
   * wrong inventory item to the wrong line).
   *
   * Returns the line ↔ inventory-item pairing computed at creation time so the
   * downstream link step pairs explicitly rather than positionally.
   */
  @InjectTransactionManager()
  async createInvWithLines(
    inventory_order: CreateInventoryOrder,
    order_lines: CreateOrderLine[],
    @MedusaContext() sharedContext: Context = {}
  ) {
    // Input validation (runs inside the transaction; nothing is created yet, so
    // a throw here simply aborts before any write).
    // A samples/swatch order may be created empty — the lines are filled in
    // once the box arrives and someone can see what is actually in it. Every
    // other kind of order still needs something to order.
    if (!Array.isArray(order_lines) || order_lines.length === 0) {
      if (!inventory_order.is_sample) {
        throw new Error("At least one order line is required.");
      }
    }
    for (const [i, line] of order_lines.entries()) {
      if (inventory_order.is_sample) {
        // For samples, quantity and price can be zero, but not negative.
        if (typeof line.quantity !== 'number' || line.quantity < 0) {
          throw new Error(`Order line at index ${i} has invalid quantity: cannot be negative for a sample.`);
        }
        if (typeof line.price !== 'number' || line.price < 0) {
          throw new Error(`Order line at index ${i} has invalid price: cannot be negative for a sample.`);
        }
      } else {
        // For non-samples, quantity must be positive, price must be non-negative.
        if (typeof line.quantity !== 'number' || line.quantity <= 0) {
          throw new Error(`Order line at index ${i} has invalid quantity: must be positive.`);
        }
        if (typeof line.price !== 'number' || line.price < 0) {
          throw new Error(`Order line at index ${i} has invalid price: cannot be negative.`);
        }
      }
    }

    let order: InferTypeOf<typeof InventoryOrder>;
    let orderLines: OrderLinesResponse;
    try {
      // `tax_amount` is not an inventory_order column — it is a charge that rides
      // beside the order. Strip it before the order write so `createInventoryOrders`
      // never sees an unknown field, then write it as a charge below in the SAME
      // transaction (a failure there rolls the order back too).
      const { tax_amount, ...orderFields } = inventory_order;
      // Both writes share `sharedContext` → same transaction. A failure on the
      // lines rolls the order back too (rethrow below keeps us inside the
      // transaction's failure path).
      order = (await this.createInventoryOrders(
        { ...orderFields },
        sharedContext
      )) as InferTypeOf<typeof InventoryOrder>;

      orderLines = (await this.createOrderLines(
        buildOrderLinePayloads(order_lines, order.id),
        sharedContext
      )) as OrderLinesResponse;

      // Order-level tax, recorded as a charge (NOT goods). `type: "tax"` is what
      // makes `foldOrderCharges` count it as a raise to the payable ceiling.
      if (tax_amount != null && Number(tax_amount) > 0) {
        await this.createOrderCharges(
          {
            type: "tax",
            amount: Number(tax_amount),
            note: null,
            inventory_orders_id: order.id,
          },
          sharedContext
        );
      }
    } catch (err: any) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Failed to create inventory order with lines: ${err?.message || String(err)}`
      );
    }

    const lineItemPairs = buildInventoryLineLinkPairs(orderLines, order_lines);
    // #1873 — computed here for the same reason as the item pairing: the
    // correspondence between an input line and the row it became is only known
    // at creation time. Empty when no line named a variant (raw materials).
    const lineVariantPairs = buildInventoryLineVariantPairs(orderLines, order_lines);

    return { order, orderLines, lineItemPairs, lineVariantPairs };
  }
} 

export default InventoryOrderService;
