import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import qs from "qs"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { partnerQuotesQueryKeys } from "./partner-quotes"

/**
 * Producer enquiries (#2856).
 *
 * An admin posts an enquiry FOR a producer partner (the buyer) and invites
 * supplier partners. Each supplier answers with an ordinary partner quote made
 * from the enquiry; the producer sees those quotes here and accepts one.
 *
 * One endpoint, two readers: `role=buyer` is the producer's view (with every
 * quote), `role=supplier` is an invited supplier's view (its own row only).
 */
const PARTNER_ENQUIRIES_QUERY_KEY = "partner-enquiries" as const
export const partnerEnquiriesQueryKeys = queryKeysFactory(
  PARTNER_ENQUIRIES_QUERY_KEY
)

export type EnquiryRole = "buyer" | "supplier"
export type EnquiryStatus = "open" | "closed" | "cancelled"
export type EnquirySupplierStatus = "invited" | "quoted" | "declined"

export type EnquiryPartnerRef = {
  id: string
  name: string | null
  handle?: string | null
}

export type EnquirySupplier = {
  id: string
  supplier_partner_id: string
  supplier_partner?: EnquiryPartnerRef | null
  status: EnquirySupplierStatus
  quote_id: string | null
}

export type EnquiryQuoteLine = {
  variant_id: string
  product_id?: string | null
  /** Product + variant title, composed server-side. */
  title: string | null
  thumbnail: string | null
  quantity: number
  quoted_unit_amount: number | null
  quoted_subtotal: number | null
}

export type EnquiryQuote = {
  id: string
  partner_id: string
  supplier_name: string | null
  status: string
  /** Present when the backend computes it (#1510); fall back to `status` + `expires_at`. */
  status_effective?: string | null
  currency_code: string
  quoted_subtotal: number | null
  quoted_freight: number | null
  quoted_landed_total: number | null
  /** GST frozen on the quote (#2858). Absent/null = never worked out: "at payment". */
  tax?: { status: string; total: number | null; inclusive: boolean } | null
  /** What the producer pays: landed + GST, or landed when prices already include it. */
  gross_total?: number | null
  expires_at: string | null
  accepted_cart_id: string | null
  /**
   * How an accepted quote is paid: at the supplier's own shop, or by a link
   * JYT emails when the supplier has no shop. Null until accepted.
   */
  payment?: {
    via: "storefront" | "jyt_link"
    order_id: string | null
    link_sent_at: string | null
  } | null
  lines: EnquiryQuoteLine[]
  /**
   * Optional extras the producer can tick when accepting. NOT in the totals
   * above — only picked ones are charged. Absent on an older backend.
   */
  extras?: EnquiryQuoteExtra[]
  /** What was picked at accept; null until accepted. */
  accepted_extras?: EnquiryAcceptedQuoteExtra[] | null
  /**
   * `customer`: emailed to the producer's own customer, who accepts and pays
   * from that email; the producer has no Accept on it. Absent on an older
   * backend = `producer`.
   */
  addressed_to?: "producer" | "customer"
  sent_to_name?: string | null
  sent_to_email?: string | null
  email_sent_at?: string | null
  /** First time the link was opened; null = not opened yet. */
  viewed_at?: string | null
}

export type EnquiryQuoteExtra = {
  /** `qx_1`, `qx_2`… — what the accept body names. */
  id: string
  label: string
  /** In the quote currency. */
  amount: number
  /** order = once · piece = × pieces in the quote · each = × a count the buyer names */
  per: "order" | "piece" | "each"
  each_label: string | null
  note: string | null
}

export type EnquiryAcceptedQuoteExtra = {
  id: string
  label: string
  amount: number
  per: "order" | "piece" | "each"
  each_label: string | null
  count: number | null
  quantity: number
  total: number
}

/** One ticked extra in the accept body; `count` only for `per: "each"`. */
export type AcceptQuoteExtraPick = { id: string; count?: number }

export type PartnerEnquiry = {
  id: string
  buyer_partner_id: string
  buyer_partner?: EnquiryPartnerRef | null
  title: string
  details: string | null
  quantity: number | null
  /** ISO-2, lower case. */
  destination_country_code: string | null
  /** The producer's own customer the goods are for (e.g. "Richa"). */
  for_customer_name?: string | null
  /**
   * Set = the supplier's quote goes to this customer, who buys from the
   * supplier directly. Null = it goes to the producer, who pays.
   */
  for_customer_email?: string | null
  for_customer_phone?: string | null
  ship_to_address_1?: string | null
  /** Server's reading of the above; absent on an older backend. */
  quotes_go_to?: "producer" | "customer"
  /** Where the goods ship; prefills the quote's destination. */
  ship_to_city?: string | null
  ship_to_postal_code?: string | null
  status: EnquiryStatus
  created_by_type: "admin" | "partner"
  created_at: string
  updated_at: string
  /** As a supplier this holds only MY row. */
  suppliers: EnquirySupplier[]
  /** Only on the buyer's read. */
  quotes?: EnquiryQuote[]
}

export type PartnerEnquiryListResponse = {
  enquiries: PartnerEnquiry[]
  count: number
}

export type PartnerEnquiryDetailResponse = {
  enquiry: PartnerEnquiry
  role: EnquiryRole
}

export type ListPartnerEnquiriesParams = {
  role?: EnquiryRole
  status?: EnquiryStatus
  limit?: number
  offset?: number
}

export type UpdatePartnerEnquiryPayload = {
  title?: string
  details?: string | null
  quantity?: number | null
  destination_country_code?: string | null
}

export type AcceptEnquiryQuoteResponse = {
  acceptance: unknown
  /** Null when the supplier has no shop of their own (`payment_via: "jyt_link"`): JYT emails a payment link. */
  checkout_url: string | null
  payment_via?: "storefront" | "jyt_link"
}

export const usePartnerEnquiries = (
  params?: ListPartnerEnquiriesParams,
  options?: Omit<
    UseQueryOptions<
      PartnerEnquiryListResponse,
      FetchError,
      PartnerEnquiryListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerEnquiriesQueryKeys.list(params),
    queryFn: async () => {
      const q = qs.stringify(params || {}, { skipNulls: true })
      return await sdk.client.fetch<PartnerEnquiryListResponse>(
        `/partners/enquiries${q ? `?${q}` : ""}`,
        { method: "GET" }
      )
    },
    ...options,
  })

  return {
    ...data,
    enquiries: data?.enquiries ?? [],
    count: data?.count ?? 0,
    ...rest,
  }
}

export const usePartnerEnquiry = (
  id: string,
  options?: Omit<
    UseQueryOptions<
      PartnerEnquiryDetailResponse,
      FetchError,
      PartnerEnquiryDetailResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerEnquiriesQueryKeys.detail(id),
    queryFn: async () =>
      await sdk.client.fetch<PartnerEnquiryDetailResponse>(
        `/partners/enquiries/${id}`,
        { method: "GET" }
      ),
    enabled: !!id,
    ...options,
  })

  return { enquiry: data?.enquiry, role: data?.role, ...rest }
}

/** Lists and the one detail — every enquiry write changes both. */
export const invalidateEnquiry = async (id?: string | null) => {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: partnerEnquiriesQueryKeys.lists(),
    }),
    id
      ? queryClient.invalidateQueries({
          queryKey: partnerEnquiriesQueryKeys.detail(id),
        })
      : Promise.resolve(),
  ])
}

/** Buyer only, and only while the enquiry is open. */
export const useUpdatePartnerEnquiry = (
  id: string,
  options?: UseMutationOptions<
    { enquiry: PartnerEnquiry },
    FetchError,
    UpdatePartnerEnquiryPayload
  >
) => {
  return useMutation({
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ enquiry: PartnerEnquiry }>(
        `/partners/enquiries/${id}`,
        { method: "POST", body: payload }
      ),
    ...options,
    onSuccess: async (...args) => {
      await invalidateEnquiry(id)
      options?.onSuccess?.(...args)
    },
  })
}

/** Supplier only, and only while my row is still `invited`. */
export const useDeclinePartnerEnquiry = (
  id: string,
  options?: UseMutationOptions<{ enquiry: PartnerEnquiry }, FetchError, void>
) => {
  return useMutation({
    mutationFn: async () =>
      await sdk.client.fetch<{ enquiry: PartnerEnquiry }>(
        `/partners/enquiries/${id}/decline`,
        { method: "POST" }
      ),
    ...options,
    onSuccess: async (...args) => {
      await invalidateEnquiry(id)
      options?.onSuccess?.(...args)
    },
  })
}

/**
 * Buyer accepts one supplier's quote. Runs the same accept workflow as the
 * public quote page, so a second press returns the same cart, not a new one.
 */
export const useAcceptEnquiryQuote = (
  id: string,
  options?: UseMutationOptions<
    AcceptEnquiryQuoteResponse,
    FetchError,
    {
      quote_id: string
      shipping_address?: Record<string, unknown>
      extras?: AcceptQuoteExtraPick[]
    }
  >
) => {
  return useMutation({
    mutationFn: async ({ quote_id, shipping_address, extras }) =>
      await sdk.client.fetch<AcceptEnquiryQuoteResponse>(
        `/partners/enquiries/${id}/quotes/${quote_id}/accept`,
        {
          method: "POST",
          body: {
            ...(shipping_address ? { shipping_address } : {}),
            ...(extras?.length ? { extras } : {}),
          },
        }
      ),
    ...options,
    onSuccess: async (...args) => {
      await Promise.all([
        invalidateEnquiry(id),
        queryClient.invalidateQueries({
          queryKey: partnerQuotesQueryKeys.all,
        }),
      ])
      options?.onSuccess?.(...args)
    },
  })
}
