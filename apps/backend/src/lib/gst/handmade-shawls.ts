import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { decideInGstSlab, isShawlHsCode } from "../../modules/in-gst-tax/lib/slab"
import { TAX_INVOICE_MODULE } from "../../modules/tax_invoice"
import { classifyProductTaxClassWorkflow } from "../../workflows/tax/classify-product-tax-class"

/**
 * The staff mark that makes a handmade shawl 5% GST at any price.
 *
 * 🔴 Two writers, two columns. `confirmHandmadeShawl` is for JYT staff and is
 * the only one that moves a tax rate. `recordPartnerSays` keeps the partner's
 * word for staff to read; no rate looks at it.
 */

const WORDS = "shawl|stole|pashmina|scarf|scarves|dushala|muffler"

/** Worth asking about: a shawl's HSN, or a shawl's word in the title. Decides who is ASKED, never the rate. */
export const looksLikeShawl = (product: { title?: string | null; hs_code?: string | null }): boolean =>
  isShawlHsCode(product.hs_code) || new RegExp(`\\b(${WORDS})s?\\b`, "i").test(String(product.title ?? ""))

export type HandmadeShawl = {
  product_id: string
  /** Shawl by HSN or title: whether the question makes sense for this product. */
  shawl: boolean
  hs_code: string | null
  /** JYT staff's mark. */
  confirmed: boolean
  confirmed_at: string | null
  confirmed_by: string | null
  note: string | null
  /** The mark is set and the HSN is a shawl's, so the product is 5% at any price. */
  gst_5_at_any_price: boolean
  partner_says: boolean | null
  partner_said_at: string | null
}

const marks = (c: MedusaContainer): any => c.resolve(TAX_INVOICE_MODULE)

async function readProduct(container: MedusaContainer, productId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "title", "hs_code"],
    filters: { id: productId },
  })
  if (!data?.[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Product ${productId} not found`)
  return data[0]
}

const describe = (product: any, mark: any): HandmadeShawl => ({
  product_id: product.id,
  shawl: looksLikeShawl(product),
  hs_code: product.hs_code ?? null,
  confirmed: Boolean(mark?.is_confirmed),
  confirmed_at: mark?.confirmed_at ?? null,
  confirmed_by: mark?.confirmed_by ?? null,
  note: mark?.note ?? null,
  gst_5_at_any_price: Boolean(mark?.is_confirmed) && isShawlHsCode(product.hs_code),
  partner_says: mark?.partner_says ?? null,
  partner_said_at: mark?.partner_said_at ?? null,
})

const findMark = async (container: MedusaContainer, productId: string) =>
  (await marks(container).listHandmadeShawlMarks({ product_id: productId }, { take: 1 }))[0] ?? null

/** One row per product: a second first write finds the row the other one made. */
async function saveMark(container: MedusaContainer, productId: string, values: Record<string, unknown>) {
  const update = async (id: string) => (await marks(container).updateHandmadeShawlMarks([{ id, ...values }]))[0]
  const existing = await findMark(container, productId)
  if (existing) return update(existing.id)
  try {
    return (await marks(container).createHandmadeShawlMarks([{ product_id: productId, ...values }]))[0]
  } catch (e) {
    const made = await findMark(container, productId)
    if (!made) throw e
    return update(made.id)
  }
}

export async function readHandmadeShawl(container: MedusaContainer, productId: string): Promise<HandmadeShawl> {
  const [product, mark] = await Promise.all([readProduct(container, productId), findMark(container, productId)])
  return describe(product, mark)
}

/** 🔴 JYT staff only: this is what lowers the GST rate. */
export async function confirmHandmadeShawl(
  container: MedusaContainer,
  input: { product_id: string; handmade: boolean; note?: string | null; actor: string | null }
): Promise<HandmadeShawl> {
  const product = await readProduct(container, input.product_id)
  if (input.handmade && !isShawlHsCode(product.hs_code)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The 5% rate is for handmade shawls under HSN 6117 or 6214. This product's HSN is ${product.hs_code || "not set"}. Set the right HSN first.`
    )
  }
  const mark = await saveMark(container, product.id, {
    is_confirmed: input.handmade,
    confirmed_by: input.actor,
    confirmed_at: new Date(),
    note: input.note?.trim() || null,
  })
  // The over-2,500 product type is a label of the same rule. The rate above does not wait for it.
  try {
    await classifyProductTaxClassWorkflow(container as any).run({ input: { product_id: product.id } })
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`[handmade-shawl] ${product.id}: the tax class label was not refreshed: ${e?.message ?? e}`)
  }
  return describe(product, mark)
}

/** The partner's word. Changes no rate: staff read it and decide. */
export async function recordPartnerSays(
  container: MedusaContainer,
  input: { product_id: string; handmade: boolean; partner_id: string }
): Promise<HandmadeShawl> {
  const product = await readProduct(container, input.product_id)
  const mark = await saveMark(container, product.id, {
    partner_says: input.handmade,
    partner_id: input.partner_id,
    partner_said_at: new Date(),
  })
  return describe(product, mark)
}

/** What a partner may see: their own answer and whether JYT agreed. Not the staff note or who set it. */
export const forPartner = (m: HandmadeShawl) => ({
  product_id: m.product_id,
  shawl: m.shawl,
  partner_says: m.partner_says,
  confirmed: m.gst_5_at_any_price,
})

export type ShawlToReview = {
  product_id: string
  title: string
  status: string
  hs_code: string | null
  /** The dearest rupee price of a variant, GST included. */
  highest_price: number
  stores: string[]
  partner_says: boolean | null
  /** Staff marked it, but the HSN is not a shawl's, so the mark does nothing. */
  marked_but_wrong_hsn: boolean
}

/**
 * Shawl-like products that are charged 18% GST today: over the limit and not
 * marked. Reads only. The dearest price first, published before drafts.
 */
export async function listShawlsToReview(
  container: MedusaContainer,
  page: { take: number; skip: number }
): Promise<{ products: ShawlToReview[]; count: number }> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await pg.raw(
    `select p.id, p.title, p.status, p.hs_code, m.is_confirmed, m.partner_says,
            max(pr.amount) as highest_price,
            (select array_agg(distinct sc.name order by sc.name)
               from product_sales_channel psc
               join sales_channel sc on sc.id = psc.sales_channel_id and sc.deleted_at is null
              where psc.product_id = p.id and psc.deleted_at is null) as stores
       from product p
       join product_variant v on v.product_id = p.id and v.deleted_at is null
       join product_variant_price_set vps on vps.variant_id = v.id and vps.deleted_at is null
       join price pr on pr.price_set_id = vps.price_set_id and pr.deleted_at is null
                    and pr.price_list_id is null and lower(pr.currency_code) = 'inr'
       left join handmade_shawl_mark m on m.product_id = p.id and m.deleted_at is null
      where p.deleted_at is null
        and (p.title ~* ? or regexp_replace(coalesce(p.hs_code, ''), '\\D', '', 'g') ~ '^(6117|6214)' or m.id is not null)
      group by p.id, p.title, p.status, p.hs_code, m.is_confirmed, m.partner_says`,
    [`\\m(${WORDS})s?\\M`]
  )
  const all: ShawlToReview[] = ((rows ?? []) as any[])
    // The same rule the tax uses, so the list cannot disagree with the bill.
    .filter(
      (r) =>
        decideInGstSlab({
          unit_price: Number(r.highest_price),
          quantity: 1,
          is_tax_inclusive: true,
          hs_code: r.hs_code,
          handmade_shawl: Boolean(r.is_confirmed) && isShawlHsCode(r.hs_code),
        }).reason === "over_limit"
    )
    .map((r) => ({
      product_id: r.id,
      title: r.title,
      status: r.status,
      hs_code: r.hs_code ?? null,
      highest_price: Number(r.highest_price),
      stores: r.stores ?? [],
      partner_says: r.partner_says ?? null,
      marked_but_wrong_hsn: Boolean(r.is_confirmed),
    }))
    .sort(
      (a, b) =>
        Number(b.status === "published") - Number(a.status === "published") ||
        b.highest_price - a.highest_price ||
        a.product_id.localeCompare(b.product_id)
    )
  return { products: all.slice(page.skip, page.skip + page.take), count: all.length }
}
