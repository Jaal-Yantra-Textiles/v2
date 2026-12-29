import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import type { StoreCreateBuyingRequestType } from "../../api/store/b2b/buying-requests/validators"
import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { requestTitle, resolveChoices } from "../../modules/partner-quote/lib/buying-request"
import { producerStorefrontUrl } from "../../modules/partner-quote/lib/quote-producer"
import { generateQuoteToken, hashQuoteToken } from "../../modules/partner-quote/lib/token"
import { PRODUCT_SPEC_MODULE } from "../../modules/product-spec"
import { backendOrigin } from "../payments/payment-link-origin"
import type { CallingShop, DepositOffer } from "./settings"

const quotes = (c: MedusaContainer): any => c.resolve(PARTNER_QUOTE_MODULE)
const graph = (c: MedusaContainer): any => c.resolve(ContainerRegistrationKeys.QUERY)

const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

/**
 * The pieces, read from OUR catalogue. The shop sends ids and quantities only:
 * a name, a picture or a price from a browser is never stored.
 */
async function readLines(container: MedusaContainer, shop: CallingShop, asked: StoreCreateBuyingRequestType["lines"]) {
  if (!asked.length) return []
  const { data } = await graph(container).graph({
    entity: "product_variant",
    fields: [
      "id",
      "title",
      "options.value",
      "options.option.title",
      "product.id",
      "product.title",
      "product.thumbnail",
      "product.status",
      "product.sales_channels.id",
    ],
    filters: { id: [...new Set(asked.map((l) => l.variant_id))] },
  })
  const byId = new Map<string, any>(((data ?? []) as any[]).map((v) => [v.id, v]))
  const specs = new Map<string, any>()
  const out: any[] = []
  for (const [position, line] of asked.entries()) {
    const v = byId.get(line.variant_id)
    const sold =
      v?.product?.status === "published" &&
      ((v.product.sales_channels ?? []) as any[]).some((c) => c?.id === shop.sales_channel_id)
    // The same answer for "no such piece" and "another shop's piece".
    if (!sold) refuse("One of the pieces is no longer sold in this shop. Please take it off your list.")

    let extras: { label: string; value: string }[] = []
    if (line.color || Object.keys(line.choices ?? {}).length) {
      if (!specs.has(v.product.id)) {
        const spec = await (container.resolve(PRODUCT_SPEC_MODULE) as any).findByProduct(v.product.id)
        specs.set(v.product.id, spec ?? null)
      }
      const picked = resolveChoices(specs.get(v.product.id), v.id, line)
      if (!picked.ok) refuse(`${v.product.title}: ${picked.problem}`)
      else extras = picked.options
    }
    const options = ((v.options ?? []) as any[])
      .filter((o) => o?.value && !(o.option?.title === "Default option" || /^default/i.test(o.value)))
      .map((o) => ({ label: o.option?.title ?? "Option", value: o.value }))
    out.push({
      product_id: v.product.id,
      variant_id: v.id,
      title: v.product.title ?? "Item",
      variant_title: v.title ?? null,
      options: [...options, ...extras],
      thumbnail: v.product.thumbnail ?? null,
      quantity: line.quantity,
      note: line.note ?? null,
      position,
    })
  }
  return out
}

/** Where the hosted payment page for a collection lives. */
export const depositPayUrl = (collectionId: string) => `${backendOrigin()}/stripe/pay/collection/${collectionId}`

/** The shop's page after paying. Null when the shop has no address yet. */
export async function depositReturnUrl(container: MedusaContainer, deposit: any): Promise<string | null> {
  if (!deposit?.partner_id) return null
  const { data } = await graph(container).graph({
    entity: "partners",
    fields: ["id", "storefront_domain", "custom_domain", "custom_domain_verified"],
    filters: { id: deposit.partner_id },
  })
  const origin = producerStorefrontUrl(data?.[0])
  return origin
    ? `${origin.replace(/\/+$/, "")}/${deposit.country_code}/buying-request/sent?id=${encodeURIComponent(deposit.enquiry_id)}`
    : null
}

/**
 * Save the request and open its deposit. The partner cannot see it yet: they
 * become its supplier only when the money is confirmed (`confirmEnquiryDeposit`).
 */
export async function createBuyingRequest(
  container: MedusaContainer,
  shop: CallingShop,
  offer: DepositOffer,
  body: StoreCreateBuyingRequestType
): Promise<{ id: string; token: string }> {
  const lines = await readLines(container, shop, body.lines)
  if (!lines.length && !body.message) refuse("Add a piece to your list, or tell us what you want.")

  const service = quotes(container)
  const payments: any = container.resolve(Modules.PAYMENT)
  const { raw, hash } = generateQuoteToken()

  const enquiry = await service.createPartnerQuoteEnquiries({
    buyer_partner_id: null,
    store_id: shop.store_id,
    title: lines.length ? requestTitle(lines) : String(body.message).split("\n")[0].slice(0, 120),
    details: body.message ?? null,
    quantity: lines.length ? lines.reduce((n, l) => n + l.quantity, 0) : null,
    destination_country_code: body.address.country_code,
    for_customer_name: body.name,
    for_customer_email: body.email,
    for_customer_phone: body.phone,
    for_customer_company: body.company ?? null,
    for_customer_tax_id: body.tax_id ?? null,
    ship_to_address_1: body.address.address_1,
    ship_to_address_2: body.address.address_2 ?? null,
    ship_to_city: body.address.city,
    ship_to_province: body.address.province ?? null,
    ship_to_postal_code: body.address.postal_code ?? null,
    wants_jyt_help: body.wants_jyt_help === true,
    status: "awaiting_deposit",
    created_by_type: "customer",
  })
  let collectionId: string | null = null
  try {
    if (lines.length) {
      await service.createPartnerQuoteEnquiryLines(lines.map((l) => ({ ...l, enquiry_id: enquiry.id })))
    }
    const collection = await payments.createPaymentCollections({
      amount: offer.amount,
      currency_code: offer.currency_code,
      metadata: { buying_request_deposit: enquiry.id },
    })
    collectionId = collection.id
    await service.createPartnerQuoteEnquiryDeposits({
      enquiry_id: enquiry.id,
      partner_id: shop.partner.id,
      store_id: shop.store_id,
      sales_channel_id: shop.sales_channel_id,
      region_id: offer.region_id,
      amount: offer.amount,
      currency_code: offer.currency_code,
      country_code: body.country_code,
      payment_collection_id: collection.id,
      token_hash: hash,
      status: "awaiting_payment",
    })
  } catch (e) {
    if (collectionId) await payments.deletePaymentCollections([collectionId]).catch(() => {})
    await service.deletePartnerQuoteEnquiries([enquiry.id]).catch(() => {})
    throw e
  }
  if (body.replaces) await replaceUnpaid(container, shop, body.replaces)
  return { id: enquiry.id, token: raw }
}

/** The buyer changed their list before paying: the earlier link stops. */
async function replaceUnpaid(container: MedusaContainer, shop: CallingShop, token: string) {
  const found = await depositByToken(container, shop, token)
  if (!found || found.deposit.status !== "awaiting_payment") return
  await quotes(container).updatePartnerQuoteEnquiryDeposits({ id: found.deposit.id, refund_reason: "replaced" })
  await (container.resolve(Modules.PAYMENT) as any).updatePaymentCollections(found.deposit.payment_collection_id, {
    status: "canceled",
  })
}

/** The buyer's own request, by the token only their browser holds, in this shop only. */
export async function depositByToken(
  container: MedusaContainer,
  shop: CallingShop,
  token: string
): Promise<{ deposit: any; enquiry: any } | null> {
  if (!token) return null
  const [deposit] = await quotes(container).listPartnerQuoteEnquiryDeposits({ token_hash: hashQuoteToken(token) }, { take: 1 })
  if (!deposit || deposit.store_id !== shop.store_id) return null
  const [enquiry] = await quotes(container).listPartnerQuoteEnquiries({ id: deposit.enquiry_id }, { take: 1, relations: ["lines"] })
  return enquiry ? { deposit, enquiry } : null
}
