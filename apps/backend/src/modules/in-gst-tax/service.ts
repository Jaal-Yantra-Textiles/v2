import type { ITaxProvider, Logger, TaxTypes } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { confirmedHandmadeShawls } from "./lib/handmade"
import {
  decideInGstSlab,
  IN_GST_HIGH_RATE,
  IN_GST_LOW_RATE,
  shippingRate,
} from "./lib/slab"

/**
 * India GST tax provider (#2973). Set on the IN tax region only.
 *
 * ## Why a provider and not the product-type tag
 * The 18% band used to hang off a JYT product type
 * (`jyt_tax_in_textile_over_2500`) that a classifier put on products whose
 * dearest INR variant was over ₹2,500. That missed, on prod 2026-12-20:
 * - every design-order line (no product → always 5%; #5020 short ₹3,639.84),
 * - every shipping line (no product → always 5%; #5024 short ₹39.29),
 * - 23 products that already carried another type ("India-2024", "2026"…),
 *   which the classifier refuses to overwrite, and 2 untyped ₹44,000 shawls,
 * - discounts (the tag looked at list price, not the price paid),
 * - the per-metre variants of 9 fabric products with no HS code (taxed 18%).
 * One rule here, per line, from the price actually paid, covers all of them,
 * for every partner store (they all share the one IN tax region).
 *
 * ## Rule
 * See `lib/slab.ts`. Shipping takes the highest rate of the goods in the same
 * call. An explicit admin override (any non-default rate on the region other
 * than the old 18% tag rate) is still honoured as configured.
 *
 * ## Where the extra facts come from
 * The Tax module hands us only `unit_price`, `quantity`, `product_id`. The
 * discount, `is_tax_inclusive` and HS code are read straight from the line /
 * adjustment / product rows by id (cart lines `cali_…`, order lines
 * `ordli_…`). A line with no row (a quote's synthesized line) falls back to:
 * no discount, inclusive when the currency is INR, no HS code.
 *
 * The handmade-shawl mark is read by product id, so a quote gets it too.
 */

/** The 18% rate the old classifier tag pointed at — superseded by this rule. */
const LEGACY_TAG_RATE_CODE = "IN-GST-OVER-2500"

type LineFacts = {
  is_tax_inclusive: boolean | null
  discount: number
  hs_code: string | null
}

type Cradle = {
  logger?: Logger
  [ContainerRegistrationKeys.PG_CONNECTION]?: any
}

export default class InGstTaxProvider implements ITaxProvider {
  static identifier = "in-gst"

  protected readonly cradle_: Cradle
  protected readonly logger_?: Logger

  constructor(cradle: Cradle) {
    this.cradle_ = cradle
    try {
      this.logger_ = cradle.logger
    } catch {
      this.logger_ = undefined
    }
  }

  getIdentifier(): string {
    return InGstTaxProvider.identifier
  }

  async getTaxLines(
    itemLines: TaxTypes.ItemTaxCalculationLine[],
    shippingLines: TaxTypes.ShippingTaxCalculationLine[],
    _context: TaxTypes.TaxCalculationContext
  ): Promise<(TaxTypes.ItemTaxLineDTO | TaxTypes.ShippingTaxLineDTO)[]> {
    const facts = await this.loadFacts(itemLines)
    const handmade = await this.handmadeAmong(itemLines.map((l) => l.line_item.product_id))
    const out: (TaxTypes.ItemTaxLineDTO | TaxTypes.ShippingTaxLineDTO)[] = []
    const goodsRates: number[] = []

    for (const l of itemLines) {
      const override = explicitOverride(l.rates)
      if (override) {
        goodsRates.push(Number(override.rate ?? 0))
        out.push(this.itemLine(l, Number(override.rate ?? 0), override))
        continue
      }

      const item = l.line_item
      const currency = String(item.currency_code ?? "inr").toLowerCase()
      if (currency !== "inr") {
        // The ₹2,500 test needs rupees; keep the region's rates as configured.
        for (const r of l.rates) {
          goodsRates.push(Number(r.rate ?? 0))
          out.push(this.itemLine(l, Number(r.rate ?? 0), r))
        }
        continue
      }

      const f = facts.get(item.id)
      const decision = decideInGstSlab({
        unit_price: Number(item.unit_price ?? 0),
        quantity: Number(item.quantity ?? 1),
        line_discount: f?.discount ?? 0,
        is_tax_inclusive: f?.is_tax_inclusive ?? true,
        hs_code: f?.hs_code ?? null,
        handmade_shawl: handmade.has(item.product_id),
      })
      goodsRates.push(decision.rate)
      out.push(this.itemLine(l, decision.rate, pickRate(l.rates, decision.rate)))
    }

    // Medusa sends shipping in its OWN call, with no item lines. Then the goods
    // are read from the same cart / order.
    const siblingRates =
      shippingLines.length && !itemLines.length
        ? await this.loadSiblingGoodsRates(shippingLines.map((s) => s.shipping_line.id))
        : new Map<string, number[]>()
    for (const s of shippingLines) {
      const override = explicitOverride(s.rates)
      const goods = itemLines.length ? goodsRates : siblingRates.get(s.shipping_line.id) ?? []
      const rate = override ? Number(override.rate ?? 0) : shippingRate(goods)
      const named = override ?? pickRate(s.rates, rate)
      out.push({
        rate_id: named?.id,
        rate,
        name: named?.name ?? gstName(rate),
        code: named?.code || "GST",
        shipping_line_id: s.shipping_line.id,
        provider_id: this.getIdentifier(),
      })
    }

    return out
  }

  private itemLine(
    l: TaxTypes.ItemTaxCalculationLine,
    rate: number,
    named: TaxTypes.TaxRateDTO | undefined
  ): TaxTypes.ItemTaxLineDTO {
    return {
      rate_id: named?.id,
      rate,
      name: named?.name ?? gstName(rate),
      code: named?.code || "GST",
      line_item_id: l.line_item.id,
      provider_id: this.getIdentifier(),
    }
  }

  /**
   * Goods rates on the cart / order each shipping method belongs to. Only INR
   * lines count; a line that is not in rupees keeps whatever the region says,
   * so it does not move shipping. Never throws.
   */
  private async loadSiblingGoodsRates(
    shippingIds: string[]
  ): Promise<Map<string, number[]>> {
    const out = new Map<string, number[]>()
    const pg = this.pg()
    if (!pg || !shippingIds.length) return out

    const lineCols = `li.id, li.unit_price, li.is_tax_inclusive, li.product_id, p.hs_code`
    try {
      const cartRows = await pg.raw(
        `select sm.id as shipping_id, ${lineCols}, li.quantity, c.currency_code,
                coalesce((select sum(a.amount) from cart_line_item_adjustment a
                          where a.item_id = li.id and a.deleted_at is null), 0) as discount
           from cart_shipping_method sm
           join cart c on c.id = sm.cart_id
           join cart_line_item li on li.cart_id = sm.cart_id and li.deleted_at is null
           left join product p on p.id = li.product_id
          where sm.id = any(?)`,
        [shippingIds.filter((id) => id.startsWith("casm_"))]
      )
      // Order lines: the order's latest version of each item.
      const orderRows = await pg.raw(
        `select os.shipping_method_id as shipping_id, ${lineCols}, oi.quantity, o.currency_code,
                coalesce((select sum(a.amount) from order_line_item_adjustment a
                          where a.item_id = li.id and a.deleted_at is null
                            and a.version = (select max(a2.version) from order_line_item_adjustment a2
                                              where a2.item_id = li.id and a2.deleted_at is null)), 0) as discount
           from order_shipping os
           join "order" o on o.id = os.order_id
           join order_item oi on oi.order_id = os.order_id and oi.deleted_at is null
                             and oi.version = (select max(oi2.version) from order_item oi2
                                                where oi2.order_id = os.order_id and oi2.deleted_at is null)
           join order_line_item li on li.id = oi.item_id and li.deleted_at is null
           left join product p on p.id = li.product_id
          where os.shipping_method_id = any(?) and os.deleted_at is null and oi.quantity > 0`,
        [shippingIds.filter((id) => !id.startsWith("casm_"))]
      )
      const goods = [...(cartRows.rows ?? []), ...(orderRows.rows ?? [])]
      const handmade = await this.handmadeAmong(goods.map((r) => r.product_id))
      for (const r of goods) {
        if (String(r.currency_code ?? "").toLowerCase() !== "inr") continue
        const d = decideInGstSlab({
          unit_price: Number(r.unit_price ?? 0),
          quantity: Number(r.quantity ?? 1),
          line_discount: Number(r.discount ?? 0),
          is_tax_inclusive: r.is_tax_inclusive ?? true,
          hs_code: r.hs_code ?? null,
          handmade_shawl: handmade.has(r.product_id),
        })
        const list = out.get(r.shipping_id) ?? []
        list.push(d.rate)
        out.set(r.shipping_id, list)
      }
    } catch (e: any) {
      this.logger_?.warn?.(
        `[in-gst] could not read the goods for shipping, using 5%: ${e?.message ?? e}`
      )
    }
    return out
  }

  private handmadeAmong(productIds: Array<string | null | undefined>): Promise<Set<string>> {
    return confirmedHandmadeShawls(this.pg(), productIds, (m) => this.logger_?.warn?.(m))
  }

  private pg(): any {
    try {
      return this.cradle_[ContainerRegistrationKeys.PG_CONNECTION]
    } catch {
      return undefined
    }
  }

  /** Discount, tax-inclusiveness and HS code per line id. Never throws. */
  private async loadFacts(
    itemLines: TaxTypes.ItemTaxCalculationLine[]
  ): Promise<Map<string, LineFacts>> {
    const facts = new Map<string, LineFacts>()
    const ids = itemLines.map((l) => l.line_item.id).filter(Boolean)
    if (!ids.length) return facts

    const pg = this.pg()
    if (!pg) return facts

    try {
      const cartIds = ids.filter((id) => id.startsWith("cali_"))
      const orderIds = ids.filter((id) => !id.startsWith("cali_"))

      if (cartIds.length) {
        const rows = await pg.raw(
          `select li.id, li.is_tax_inclusive, p.hs_code,
                  coalesce((select sum(a.amount) from cart_line_item_adjustment a
                            where a.item_id = li.id and a.deleted_at is null), 0) as discount
             from cart_line_item li
             left join product p on p.id = li.product_id
            where li.id = any(?) and li.deleted_at is null`,
          [cartIds]
        )
        for (const r of rows.rows ?? []) {
          facts.set(r.id, {
            is_tax_inclusive: r.is_tax_inclusive,
            discount: Number(r.discount ?? 0),
            hs_code: r.hs_code ?? null,
          })
        }
      }

      if (orderIds.length) {
        // Order adjustments are versioned: only the latest version counts.
        const rows = await pg.raw(
          `select li.id, li.is_tax_inclusive, p.hs_code,
                  coalesce((select sum(a.amount) from order_line_item_adjustment a
                            where a.item_id = li.id and a.deleted_at is null
                              and a.version = (select max(a2.version) from order_line_item_adjustment a2
                                                where a2.item_id = li.id and a2.deleted_at is null)), 0) as discount
             from order_line_item li
             left join product p on p.id = li.product_id
            where li.id = any(?) and li.deleted_at is null`,
          [orderIds]
        )
        for (const r of rows.rows ?? []) {
          facts.set(r.id, {
            is_tax_inclusive: r.is_tax_inclusive,
            discount: Number(r.discount ?? 0),
            hs_code: r.hs_code ?? null,
          })
        }
      }
    } catch (e: any) {
      this.logger_?.warn?.(
        `[in-gst] could not read line facts, using list price: ${e?.message ?? e}`
      )
    }
    return facts
  }
}

/**
 * A rate somebody set on purpose for this product / type / shipping option:
 * any non-default rate except the old classifier tag, which this provider
 * replaces.
 */
function explicitOverride(
  rates: TaxTypes.TaxRateDTO[]
): TaxTypes.TaxRateDTO | undefined {
  return rates.find((r) => !r.is_default && r.code !== LEGACY_TAG_RATE_CODE)
}

/** Reuse the region's own row (id + name) when one carries this rate. */
function pickRate(
  rates: TaxTypes.TaxRateDTO[],
  rate: number
): TaxTypes.TaxRateDTO | undefined {
  return rates.find((r) => Number(r.rate) === rate)
}

function gstName(rate: number): string {
  if (rate === IN_GST_HIGH_RATE) return "GST 18%"
  if (rate === IN_GST_LOW_RATE) return "GST 5%"
  return `GST ${rate}%`
}
