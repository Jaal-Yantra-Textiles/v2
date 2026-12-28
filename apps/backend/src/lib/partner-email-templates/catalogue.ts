import { STORE_EMAIL_TEMPLATES, type StoreEmailTemplate } from "../store-email-templates/templates"

/**
 * The emails a partner may word themselves: exactly the shop's own set
 * (#343, `STORE_EMAIL_TEMPLATES`): what a buyer gets from the shop, plus the
 * few that tell the shop owner about their own orders. Nothing JYT-internal,
 * nothing to makers, nothing to JYT staff.
 */
export type PartnerEmailEntry = {
  template_key: string
  name: string
  description: string
  /** "buyer" = to the shop's buyers; "shop_owner" = to the partner. */
  audience: StoreEmailTemplate["audience"]
  shipped: StoreEmailTemplate
}

export const PARTNER_EMAILS: readonly PartnerEmailEntry[] = STORE_EMAIL_TEMPLATES.map((t) => ({
  template_key: t.template_key,
  name: t.name,
  description: t.description,
  audience: t.audience,
  shipped: t,
}))

const BY_KEY = new Map(PARTNER_EMAILS.map((e) => [e.template_key, e]))

export function partnerEmailEntry(key: string): PartnerEmailEntry | null {
  return BY_KEY.get(String(key ?? "")) ?? null
}

export function isPartnerEmailKey(key: unknown): boolean {
  return typeof key === "string" && BY_KEY.has(key)
}

/**
 * Sample values for a preview and a test send. Covers every variable the
 * default set uses; one a partner's wording does not use is simply ignored.
 */
export function sampleEmailData(): Record<string, any> {
  const items = [
    {
      title: "Handwoven linen scarf",
      variant: "Indigo",
      variant_title: "Indigo",
      quantity: 1,
      price: "₹2,400.00",
      line_total: "₹2,400.00",
      thumbnail: null,
    },
    {
      title: "Cotton tote",
      variant: null,
      variant_title: null,
      quantity: 2,
      price: "₹650.00",
      line_total: "₹1,300.00",
      thumbnail: null,
    },
  ]
  return {
    order_id: "order_sample",
    order_display_id: 1042,
    order_display: "#1042",
    order_total: "₹3,700.00",
    subtotal: "₹3,700.00",
    shipping: "₹0.00",
    shipping_total: "₹0.00",
    tax: "₹0.00",
    tax_total: "₹0.00",
    grand_total: "₹3,700.00",
    paid: "₹3,700.00",
    paid_total: "₹3,700.00",
    net_paid: "₹3,700.00",
    refunded_total: "₹0.00",
    balance_due: null,
    balance_amount: null,
    balance_when: null,
    amount_due: "₹1,200.00",
    credit_amount: "₹500.00",
    refund_amount: "₹650.00",
    currency_upper: "INR",
    customer_name: "Asha",
    customer_email: "asha@example.com",
    items,
    note: null,
    reason: "Item out of stock",
    item_title: "Handwoven linen scarf",
    invoice_number: "INV-1042",
    invoice_date: new Date().toISOString(),
    pay_url: "https://example.com/pay",
    order_url: "https://example.com/account/orders",
    feedback_url: "https://example.com/feedback",
    reset_url: "https://example.com/reset",
    store_url: "https://example.com",
    url: "https://example.com",
    tracking_number: "D1000000001",
    tracking_url: "https://example.com/track",
    carrier: "Delhivery",
    label: "Delhivery",
    delivered_at: new Date().toISOString(),
    shipping_address_line1: "12 Mall Road",
    shipping_address_line2: "",
    shipping_city: "Dharamshala",
    shipping_postal_code: "176215",
    shipping_country: "India",
    where_detail: "the shop counter",
    pickup: { name: "Main shop", place: "12 Mall Road, Dharamshala" },
    payment: { method: "UPI", paid: "₹3,700.00", balance_due: null },
    payment_status: "Paid",
    payment_method: "UPI",
    code: "482913",
    ttl_days: 7,
    taxable: "₹3,700.00",
    title: "Handwoven linen scarf",
    quantity: 1,
    price: "₹2,400.00",
    variant: "Indigo",
    order: { id: "order_sample", display_id: 1042, email: "asha@example.com", items },
    customer: { first_name: "Asha" },
  }
}
