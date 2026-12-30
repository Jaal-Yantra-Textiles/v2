import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * #2856 — producer enquiries: we post a job FOR a producer partner and invite
 * supplier partners; each supplier answers with a normal partner quote.
 */
export const enquiryQueryKeys = queryKeysFactory("quote_enquiries" as const)

export type EnquiryStatus = "awaiting_deposit" | "open" | "closed" | "cancelled"
export type EnquirySupplierStatus = "invited" | "quoted" | "declined"

export type EnquiryPartnerRef = { id: string; name: string; handle?: string | null }

export type EnquirySupplier = {
  id: string
  supplier_partner_id: string
  supplier_partner: EnquiryPartnerRef | null
  status: EnquirySupplierStatus
  quote_id: string | null
}

export type EnquiryQuoteLine = {
  variant_id: string
  product_id: string
  title: string
  thumbnail: string | null
  quantity: number
  quoted_unit_amount: number
  quoted_subtotal: number
}

export type EnquiryQuoteSummary = {
  id: string
  partner_id: string
  supplier_name: string | null
  status: string
  currency_code: string
  quoted_subtotal: number | null
  quoted_freight: number | null
  quoted_landed_total: number | null
  /** GST frozen on the quote (#2858). null = never worked out: "at payment". */
  tax: { status: string; total: number | null; inclusive: boolean } | null
  /** What the producer pays (landed + GST, or landed when prices include it). */
  gross_total: number | null
  expires_at: string | null
  accepted_cart_id: string | null
  /** Null until accepted. `jyt_link`: supplier has no shop, admin sends the link. */
  payment: { via: "storefront" | "jyt_link"; order_id: string | null; link_sent_at: string | null } | null
  lines: EnquiryQuoteLine[]
  /** Optional extras the buyer can pick (not in the totals above). Older API: absent. */
  extras?: Array<{
    id: string
    label: string
    amount: number
    per: "order" | "piece" | "each"
    each_label: string | null
    note: string | null
  }>
  /** What was picked at accept; null until accepted. */
  accepted_extras?: Array<{
    id: string
    label: string
    amount: number
    per: "order" | "piece" | "each"
    each_label: string | null
    count: number | null
    quantity: number
    total: number
  }> | null
  /** `customer` = emailed to the producer's customer; she accepts, not the producer. Older API: absent. */
  addressed_to?: "producer" | "customer"
  sent_to_name?: string | null
  sent_to_email?: string | null
  email_sent_at?: string | null
  viewed_at?: string | null
}

export type EnquiryRequestLine = {
  id: string
  product_id: string | null
  variant_id: string | null
  title: string
  variant_title: string | null
  options: { label: string; value: string }[]
  thumbnail: string | null
  quantity: number
  note: string | null
}

export type EnquiryDeposit = {
  status: string
  amount: number
  currency_code: string
  paid_at: string | null
  /** The day it goes back by itself: after the first week, or after the newest quote ran out. */
  refund_due_at: string | null
  /** A quote is on offer, so that day follows the quote. */
  quoted?: boolean
  refunded_at: string | null
  refund_reason: string | null
  refund_error?: string | null
}

export type AdminEnquiry = {
  id: string
  /** Null = no producer: a buyer sent it from the partner's own shop (#2984). */
  buyer_partner_id: string | null
  buyer_partner: EnquiryPartnerRef | null
  title: string
  details: string | null
  quantity: number | null
  destination_country_code: string | null
  for_customer_name: string | null
  /** Set = suppliers' quotes go to this customer, not the producer. */
  for_customer_email?: string | null
  for_customer_phone?: string | null
  ship_to_address_1?: string | null
  ship_to_city: string | null
  ship_to_postal_code: string | null
  quotes_go_to?: "producer" | "customer"
  ship_to_address_2?: string | null
  ship_to_province?: string | null
  for_customer_company?: string | null
  for_customer_tax_id?: string | null
  from_shop?: boolean
  wants_jyt_help?: boolean
  lines?: EnquiryRequestLine[]
  files?: { url: string; name: string; type: string }[]
  deposit?: EnquiryDeposit | null
  status: EnquiryStatus
  created_by_type: "admin" | "partner" | "customer"
  created_at: string
  updated_at: string
  suppliers: EnquirySupplier[]
  quotes: EnquiryQuoteSummary[]
}

export type EnquiryListQuery = {
  limit?: number
  offset?: number
  status?: string
  buyer_partner_id?: string
}

export type CreateEnquiryBody = {
  buyer_partner_id: string
  title: string
  details?: string | null
  quantity?: number | null
  destination_country_code?: string | null
  for_customer_name?: string | null
  for_customer_email?: string | null
  for_customer_phone?: string | null
  ship_to_address_1?: string | null
  ship_to_city?: string | null
  ship_to_postal_code?: string | null
  supplier_partner_ids: string[]
}

export type UpdateEnquiryBody = Partial<
  Pick<
    AdminEnquiry,
    | "title"
    | "details"
    | "quantity"
    | "destination_country_code"
    | "for_customer_name"
    | "for_customer_email"
    | "for_customer_phone"
    | "ship_to_address_1"
    | "ship_to_city"
    | "ship_to_postal_code"
    | "status"
  >
> & { supplier_partner_ids?: string[] }

export const useQuoteEnquiries = (query: EnquiryListQuery = {}) =>
  useQuery({
    queryKey: enquiryQueryKeys.list(query),
    queryFn: () =>
      sdk.client.fetch<{ enquiries: AdminEnquiry[]; count: number }>("/admin/quote-enquiries", { query }),
  })

export const useQuoteEnquiry = (id: string) =>
  useQuery({
    queryKey: enquiryQueryKeys.detail(id),
    queryFn: () => sdk.client.fetch<{ enquiry: AdminEnquiry }>(`/admin/quote-enquiries/${id}`),
    enabled: !!id,
  })

export const useCreateQuoteEnquiry = () => {
  const qc = useQueryClient()
  return useMutation<{ enquiry: AdminEnquiry }, FetchError, CreateEnquiryBody>({
    mutationFn: (body) => sdk.client.fetch("/admin/quote-enquiries", { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: enquiryQueryKeys.lists() }),
  })
}

/** Fields, status and the supplier set all go through this one route. */
export const useUpdateQuoteEnquiry = (id: string) => {
  const qc = useQueryClient()
  return useMutation<{ enquiry: AdminEnquiry }, FetchError, UpdateEnquiryBody>({
    mutationFn: (body) => sdk.client.fetch(`/admin/quote-enquiries/${id}`, { method: "POST", body }),
    onSuccess: ({ enquiry }) => {
      qc.setQueryData(enquiryQueryKeys.detail(id), { enquiry })
      return qc.invalidateQueries({ queryKey: enquiryQueryKeys.all })
    },
  })
}

/** Real money: the buyer's deposit goes back through the payment provider. */
export const useRefundEnquiryDeposit = (id: string) => {
  const qc = useQueryClient()
  return useMutation<{ enquiry: AdminEnquiry }, FetchError, void>({
    mutationFn: () => sdk.client.fetch(`/admin/quote-enquiries/${id}/refund-deposit`, { method: "POST", body: {} }),
    // Also after an error: a refused refund changes the deposit's status too.
    onSettled: () => qc.invalidateQueries({ queryKey: enquiryQueryKeys.all }),
  })
}

export type EnquiryPaymentLinkResult = {
  preview: boolean
  sent: boolean
  quote_id: string
  cart_id: string
  order_id: string | null
  created_order: boolean
  to: string | null
  amount_due: string | null
  pay_url: string | null
}

/**
 * The producer accepted a quote from a supplier with no shop: make the order
 * and email the producer a payment link. Preview first; send with confirm.
 */
export const useEnquiryPaymentLink = (id: string) => {
  const qc = useQueryClient()
  return useMutation<
    { payment_link: EnquiryPaymentLinkResult },
    FetchError,
    { quote_id?: string; preview?: boolean; confirm?: boolean }
  >({
    mutationFn: (body) =>
      sdk.client.fetch(`/admin/quote-enquiries/${id}/payment-link`, { method: "POST", body }),
    onSuccess: (_res, body) => {
      if (body.preview) return
      return qc.invalidateQueries({ queryKey: enquiryQueryKeys.all })
    },
  })
}
