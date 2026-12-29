import { ContainerRegistrationKeys, MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  addDraftOrderItemsWorkflow,
  beginDraftOrderEditWorkflow,
  cancelDraftOrderEditWorkflow,
  confirmDraftOrderEditWorkflow,
  updateDraftOrderItemWorkflow,
} from "@medusajs/medusa/core-flows"

import { normalizeGstin } from "../modules/partner/tax-id-lib"
import { createPartnerProductWorkflow } from "../workflows/partner/create-partner-product"

/**
 * Partner draft orders (#2717 follow-up): a seller builds an order for a
 * buyer by hand (a WhatsApp sale, a shop-floor sale, a B2B buyer), as a real
 * Medusa draft order in their own store's sales channel. They pick or add
 * the customer (Individual, or Business with company + GSTIN), add lines from
 * their catalogue or make a product on the way, set prices, then convert it
 * to an order. From there the ordinary order routes take payment and ship it.
 */

export type CustomerType = "individual" | "business"

export type DraftCustomerInput = {
  /** An existing customer of this store. */
  id?: string
  type?: CustomerType
  email?: string
  first_name?: string
  last_name?: string
  phone?: string
  company_name?: string
  gstin?: string
}

export type DraftItemInput =
  | { variant_id: string; quantity: number; unit_price?: number }
  | {
      new_product: { title: string; price: number; description?: string; thumbnail?: string }
      quantity: number
      unit_price?: number
    }


const clean = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined
  const t = v.trim()
  return t ? t : undefined
}

/**
 * PURE: what a buyer's type means on the record. A Business carries a company
 * name (required) and optionally a GSTIN, which the invoice prints for B2B
 * GST. An Individual carries neither, even if the form sent them.
 */
export function normaliseDraftCustomer(input: DraftCustomerInput): {
  type: CustomerType
  email?: string
  first_name?: string
  last_name?: string
  phone?: string
  company_name?: string
  gstin?: string
} {
  const type: CustomerType = input.type === "business" ? "business" : "individual"
  const out = {
    type,
    email: clean(input.email)?.toLowerCase(),
    first_name: clean(input.first_name),
    last_name: clean(input.last_name),
    phone: clean(input.phone),
    company_name: undefined as string | undefined,
    gstin: undefined as string | undefined,
  }
  if (type === "business") {
    out.company_name = clean(input.company_name)
    if (!out.company_name) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A business customer needs a company name.")
    }
    const gstin = clean(input.gstin)?.toUpperCase()
    if (gstin) {
      if (!normalizeGstin(gstin)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `"${gstin}" is not a valid GSTIN (15 characters, like 22AAAAA0000A1Z5).`
        )
      }
      out.gstin = normalizeGstin(gstin)
    }
  }
  return out
}

/** PURE: the order metadata that records who the buyer is, for the invoice. */
export function draftBuyerMetadata(c: ReturnType<typeof normaliseDraftCustomer>): Record<string, unknown> {
  const meta: Record<string, unknown> = { customer_type: c.type, created_via: "partner_draft_order" }
  if (c.company_name) meta.company_name = c.company_name
  if (c.gstin) meta.gstin = c.gstin
  return meta
}

/** PURE: refuse a line before any write: quantity and price must make sense. */
export function validateDraftItems(items: DraftItemInput[] | undefined): DraftItemInput[] {
  if (!Array.isArray(items) || !items.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add at least one item.")
  }
  for (const item of items) {
    const qty = Number((item as any)?.quantity)
    if (!Number.isInteger(qty) || qty < 1) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Each item needs a quantity of 1 or more.")
    }
    const price = (item as any)?.unit_price
    if (price !== undefined && (typeof price !== "number" || !Number.isFinite(price) || price < 0)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A price must be 0 or more.")
    }
    if ("new_product" in item) {
      const p = item.new_product
      if (!clean(p?.title)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "A new product needs a name.")
      }
      if (typeof p?.price !== "number" || !Number.isFinite(p.price) || p.price < 0) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `"${p.title}" needs a price of 0 or more.`)
      }
    } else if (!clean((item as any)?.variant_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Each item needs a product (variant_id) or a new_product.")
    }
  }
  return items
}

export type DraftStoreContext = {
  store_id: string
  sales_channel_id: string
  region_id: string
  currency_code: string
  country_code: string | null
}

/**
 * The partner's store, its sales channel and its region: where a draft lives.
 * A store with no channel or region cannot hold an order; say which.
 */
export async function resolveDraftStoreContext(container: MedusaContainer, store: any): Promise<DraftStoreContext> {
  if (!store?.default_sales_channel_id) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your store has no sales channel yet. Finish setting up your store first.")
  }
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let regionId: string | null = store.default_region_id ?? null
  if (!regionId) {
    const currency = (store.supported_currencies ?? []).find((c: any) => c?.is_default)?.currency_code
    if (currency) {
      const { data } = await query.graph({ entity: "region", fields: ["id"], filters: { currency_code: currency } })
      regionId = data?.[0]?.id ?? null
    }
  }
  if (!regionId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your store has no region yet. Finish setting up your store first.")
  }
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "currency_code", "countries.iso_2"],
    filters: { id: regionId },
  })
  const region = regions?.[0]
  if (!region) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Your store's region was not found.")
  }
  return {
    store_id: store.id,
    sales_channel_id: store.default_sales_channel_id,
    region_id: region.id,
    currency_code: String(region.currency_code).toLowerCase(),
    country_code: region.countries?.[0]?.iso_2 ?? null,
  }
}

/**
 * The store's customer for this draft: the one named by id (must be the
 * store's), else the store's by email, else a platform buyer adopted into the
 * store, else a new one. Same rules as POST /partners/customers (#1515): an
 * adopted buyer's record is never edited, since other stores share it.
 */
export async function ensureStoreCustomer(
  container: MedusaContainer,
  storeId: string,
  input: DraftCustomerInput
): Promise<{ customer: any; normalised: ReturnType<typeof normaliseDraftCustomer> }> {
  const customers: any = container.resolve(Modules.CUSTOMER)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: storeRows } = await query.graph({
    entity: "stores",
    fields: ["customers.id", "customers.email"],
    filters: { id: storeId },
  })
  const mine = ((storeRows?.[0] as any)?.customers ?? []) as Array<{ id: string; email?: string }>

  if (input.id) {
    if (!mine.some((c) => c.id === input.id)) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "That customer is not one of your store's customers.")
    }
    const [customer] = await customers.listCustomers({ id: input.id })
    const normalised = normaliseDraftCustomer({
      type: input.type ?? (customer?.company_name ? "business" : "individual"),
      email: customer?.email,
      first_name: customer?.first_name,
      last_name: customer?.last_name,
      phone: customer?.phone,
      company_name: input.company_name ?? customer?.company_name,
      gstin: input.gstin ?? customer?.metadata?.gstin,
    })
    return { customer, normalised }
  }

  const normalised = normaliseDraftCustomer(input)
  if (!normalised.email) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A new customer needs an email address.")
  }

  const own = mine.find((c) => String(c.email ?? "").toLowerCase() === normalised.email)
  if (own) {
    const [customer] = await customers.listCustomers({ id: own.id })
    return { customer, normalised }
  }

  const existing: any[] = await customers.listCustomers({ email: normalised.email }, { take: 10 }).catch(() => [])
  const adoptee = existing.find((c) => c?.has_account) ?? existing[0]
  if (adoptee) {
    await link.create({
      [Modules.STORE]: { store_id: storeId },
      [Modules.CUSTOMER]: { customer_id: adoptee.id },
    })
    return { customer: adoptee, normalised }
  }

  const customer = await customers.createCustomers({
    email: normalised.email,
    first_name: normalised.first_name,
    last_name: normalised.last_name,
    phone: normalised.phone,
    company_name: normalised.company_name,
    metadata: {
      customer_type: normalised.type,
      ...(normalised.gstin ? { gstin: normalised.gstin } : {}),
    },
  })
  await link.create({
    [Modules.STORE]: { store_id: storeId },
    [Modules.CUSTOMER]: { customer_id: customer.id },
  })
  return { customer, normalised }
}

/**
 * Turn the request's lines into order lines. A `new_product` is made on the
 * way: published in the partner's store at the given price, through the same
 * workflow every partner product goes through (#1380), with stock not tracked
 * (made to order) so converting the draft cannot fail on a 0 stock level. A
 * `variant_id` must be on sale in this store's channel.
 */
export async function resolveDraftLines(
  container: MedusaContainer,
  ctx: DraftStoreContext,
  partnerId: string,
  items: DraftItemInput[]
): Promise<{ lines: Array<{ variant_id: string; quantity: number; unit_price?: number }>; created_product_ids: string[] }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const lines: Array<{ variant_id: string; quantity: number; unit_price?: number }> = []
  const created: string[] = []

  const variantIds = items.filter((i): i is Extract<DraftItemInput, { variant_id: string }> => "variant_id" in i).map((i) => i.variant_id)
  if (variantIds.length) {
    const { data } = await query.graph({
      entity: "product_variant",
      fields: ["id", "product.sales_channels.id"],
      filters: { id: variantIds },
    })
    const onSale = new Set(
      (data ?? [])
        .filter((v: any) => (v?.product?.sales_channels ?? []).some((sc: any) => sc?.id === ctx.sales_channel_id))
        .map((v: any) => v.id)
    )
    const missing = variantIds.filter((id) => !onSale.has(id))
    if (missing.length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Not in your store: ${missing.join(", ")}`)
    }
  }

  for (const item of items) {
    if ("new_product" in item) {
      const p = item.new_product
      const title = p.title.trim()
      const { result } = await createPartnerProductWorkflow(container).run({
        input: {
          partnerId,
          storeId: ctx.store_id,
          product: {
            title,
            description: clean(p.description),
            status: ProductStatus.PUBLISHED,
            thumbnail: clean(p.thumbnail),
            images: clean(p.thumbnail) ? [{ url: clean(p.thumbnail) }] : undefined,
            options: [{ title: "Default option", values: ["Default option value"] }],
            variants: [
              {
                title,
                options: { "Default option": "Default option value" },
                manage_inventory: false,
                prices: [{ amount: p.price, currency_code: ctx.currency_code }],
              },
            ],
          },
          seedInventoryLevels: false,
        },
      })
      const product: any = (result as any).product
      const variantId = product?.variants?.[0]?.id
      if (!variantId) {
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `"${title}" was created without a variant.`)
      }
      created.push(product.id)
      lines.push({ variant_id: variantId, quantity: item.quantity, unit_price: item.unit_price ?? p.price })
    } else {
      lines.push({
        variant_id: item.variant_id,
        quantity: item.quantity,
        ...(item.unit_price !== undefined ? { unit_price: item.unit_price } : {}),
      })
    }
  }
  return { lines, created_product_ids: created }
}

/** Fields a draft is read back with: totals asked for, so the summary is live. */
export const DRAFT_ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "is_draft_order",
  "email",
  "currency_code",
  "region_id",
  "sales_channel_id",
  "customer_id",
  "created_at",
  "updated_at",
  "metadata",
  "total",
  "subtotal",
  "item_total",
  "item_subtotal",
  "tax_total",
  "shipping_total",
  "discount_total",
  "summary",
  "customer.id",
  "customer.email",
  "customer.first_name",
  "customer.last_name",
  "customer.phone",
  "customer.company_name",
  "shipping_address.*",
  "items.id",
  "items.title",
  "items.subtitle",
  "items.thumbnail",
  "items.variant_id",
  "items.product_id",
  "items.quantity",
  "items.unit_price",
  "items.total",
  "shipping_methods.id",
  "shipping_methods.name",
  "shipping_methods.amount",
  "shipping_methods.shipping_option_id",
  "promotions.id",
  "promotions.code",
]

/**
 * A draft of THIS partner's store, or 404. A converted order is no longer a
 * draft: the order routes own it from then on.
 */
export async function loadPartnerDraft(
  container: MedusaContainer,
  salesChannelId: string | null | undefined,
  draftId: string,
  fields: string[] = DRAFT_ORDER_FIELDS
): Promise<any> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields, filters: { id: draftId, is_draft_order: true } })
  const draft = data?.[0]
  if (!draft || !salesChannelId || draft.sales_channel_id !== salesChannelId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Draft order not found")
  }
  return draft
}

export type DraftItemEdits = {
  add?: DraftItemInput[]
  /** quantity 0 removes the line. */
  update?: Array<{ id: string; quantity?: number; unit_price?: number }>
}

/**
 * Change a draft's lines in one go: Medusa edits a draft through an order
 * change (begin → actions → confirm). Any failure cancels the change so the
 * draft is never left with an edit open that blocks the next one.
 */
export async function editDraftLines(
  container: MedusaContainer,
  input: { draft: any; ctx: DraftStoreContext; partnerId: string; actorId: string; edits: DraftItemEdits }
): Promise<{ created_product_ids: string[] }> {
  const { draft, ctx, partnerId, actorId, edits } = input
  const add = edits.add?.length ? validateDraftItems(edits.add) : []
  const known = new Map((draft.items ?? []).map((i: any) => [i.id, i]))
  const update = (edits.update ?? []).map((u) => {
    if (!known.has(u.id)) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `No line ${u.id} on this draft.`)
    }
    const quantity = u.quantity ?? Number((known.get(u.id) as any)?.quantity)
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A quantity must be 0 (remove) or more.")
    }
    if (u.unit_price !== undefined && (!Number.isFinite(u.unit_price) || u.unit_price < 0)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A price must be 0 or more.")
    }
    return { id: u.id, quantity, ...(u.unit_price !== undefined ? { unit_price: u.unit_price } : {}) }
  })
  if (!add.length && !update.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Nothing to change.")
  }

  // An edit left open by an earlier failure blocks a new one; clear it.
  await cancelDraftOrderEditWorkflow(container).run({ input: { order_id: draft.id } }).catch(() => undefined)

  const resolved = add.length ? await resolveDraftLines(container, ctx, partnerId, add) : { lines: [], created_product_ids: [] }

  await beginDraftOrderEditWorkflow(container).run({ input: { order_id: draft.id, created_by: actorId } as any })
  try {
    if (resolved.lines.length) {
      await addDraftOrderItemsWorkflow(container).run({ input: { order_id: draft.id, items: resolved.lines } })
    }
    if (update.length) {
      await updateDraftOrderItemWorkflow(container).run({ input: { order_id: draft.id, items: update } })
    }
    await confirmDraftOrderEditWorkflow(container).run({ input: { order_id: draft.id, confirmed_by: actorId } })
  } catch (e) {
    await cancelDraftOrderEditWorkflow(container).run({ input: { order_id: draft.id } }).catch(() => undefined)
    throw e
  }
  return { created_product_ids: resolved.created_product_ids }
}
