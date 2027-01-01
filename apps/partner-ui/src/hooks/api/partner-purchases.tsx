import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { finishedPriceQueryKeys, type JytMaterialLine } from "./partner-jyt-materials"
import { partnerIncomingDeliveriesQueryKeys } from "./partner-incoming-deliveries"

/**
 * #2732 — a producer buys materials from another partner.
 *
 * These are the orders where THIS partner is the buyer. The supplier's side of
 * the same order is `partner-inventory-orders`; the receipt is
 * `partner-incoming-deliveries`.
 */
export const partnerPurchasesQueryKeys = queryKeysFactory("partner-purchases" as const)
export const purchaseSuppliersQueryKeys = queryKeysFactory("partner-purchase-suppliers" as const)

export type PurchaseLine = {
  id: string
  inventory_item_id: string | null
  title: string | null
  unit_of_measure: string | null
  quantity: number
  price: number
  received: number
}

export type Purchase = {
  id: string
  status: string
  currency_code: string
  /** The supplier's price for the goods. */
  total_price: number
  /** JYT's fee on top of the supplier's price; null when this purchase carries none. */
  jyt_fee?: { percent: number; amount: number } | null
  /** What you pay: the supplier's price, courier and tax lines, and JYT's fee. */
  buyer_total?: number
  quantity: number
  order_date: string | null
  expected_delivery_date: string | null
  created_at: string
  notes: string | null
  /** #2732 S1b — the bill this purchase is paid on, once one exists. */
  bill: { id: string; status: string } | null
  /** True only once the order has actually reached the supplier (not merely paid). */
  sent_to_supplier: boolean
  /** #2732 S1c-b — this purchase replaces one that failed our check. */
  replaces_order_id: string | null
  /** #2732 S1c-b — the purchase bought to replace this one after it failed. */
  replaced_by: { id: string } | null
  /** #2732 S1c — JYT's latest quality check on the goods, once there is one. */
  quality_check: {
    result: "passed" | "failed"
    outcome: "replace" | "partial_credit" | null
    credit_amount: number | null
    notes: string | null
    photos: string[]
    checked_at: string | null
  } | null
  supplier: { id: string; name: string | null } | null
  /** Who it is going to: null = the buyer's own warehouse, or nowhere yet. */
  deliver_to?: { maker_partner_id: string; maker_name: string | null; production_run_id: string | null } | null
  /** Where it is dropped. `undecided`: paid or not, the supplier will hold it until a place is chosen. */
  drop?: { choice: DropChoice; undecided: boolean; decided_at: string | null; design_id: string | null }
  lines: PurchaseLine[]
}

export type DropChoice = "own_warehouse" | "maker" | "later"
export type DropWarehouse = { id: string; name: string | null; city: string | null }
export type DropMaker = {
  maker_partner_id: string
  maker_name: string | null
  /** The open job the fabric is set aside for; null = their job has not started. */
  run_id: string | null
  state: "working" | "not_started"
}
export type DropOptions = { warehouses: DropWarehouse[]; makers: DropMaker[] }
export type PurchaseDrop = DropOptions & {
  drop: {
    choice: DropChoice
    decided: boolean
    design_id: string | null
    maker_partner_id: string | null
    run_id: string | null
    warehouse_id: string | null
    can_change: boolean
    locked_reason: string | null
  }
}
/** What the server takes: ids only. Every address is looked up there. */
export type DropPayload = {
  to: DropChoice
  warehouse_id?: string
  maker_partner_id?: string
  run_id?: string
}

export type PurchaseSupplier = { id: string; name: string; handle: string | null; logo: string | null }

export type PurchaseSuppliersResponse = {
  producer: boolean
  has_warehouse: boolean
  /** JYT's fee on top of a supplier's price, in percent. */
  jyt_fee_percent?: number
  suppliers: PurchaseSupplier[]
}

export type SupplierMaterial = {
  id: string
  title: string
  sku: string | null
  thumbnail: string | null
  unit: string | null
  color: string | null
}

/** One row of the material catalogue: a material and the supplier who sells it. */
export type CatalogMaterial = {
  id: string
  title: string
  sku: string | null
  thumbnail: string | null
  photos: string[]
  /** Raw-material unit: Meter, Yard, Kilogram, Gram, Piece, Roll, Other. */
  unit: string | null
  color: string | null
  composition: string | null
  width: string | null
  /** The material's listed price per unit; null when none is listed. */
  unit_price: number | null
  currency_code: string | null
  minimum_order_quantity: number | null
  lead_time_days: number | null
  supplier: { id: string; name: string; logo: string | null; place: string | null }
}

export const usePurchaseCatalog = (
  options?: QOpts<{ materials: CatalogMaterial[]; count: number }>
) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseSuppliersQueryKeys.list({ catalog: true }),
    queryFn: async () =>
      sdk.client.fetch<{ materials: CatalogMaterial[]; count: number }>(
        `/partners/purchases/materials`,
        { method: "GET" }
      ),
    ...options,
  })
  return { ...rest, materials: data?.materials ?? [] }
}

/** A delivery address that needs no store (`POST /partners/warehouses`, #2061). */
export type CreateWarehousePayload = {
  name: string
  address: {
    address_1: string
    address_2?: string | null
    city?: string | null
    province?: string | null
    postal_code?: string | null
    country_code: string
    phone?: string | null
    company?: string | null
  }
}

export const useCreatePartnerWarehouse = (
  options?: UseMutationOptions<{ warehouse: { id: string } }, FetchError, CreateWarehousePayload>
) =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      sdk.client.fetch<{ warehouse: { id: string } }>(`/partners/warehouses`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      // `has_warehouse` comes back with the supplier list.
      queryClient.invalidateQueries({ queryKey: purchaseSuppliersQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

export type CreatePurchasePayload = {
  supplier_partner_id: string
  order_lines: { inventory_item_id: string; quantity: number; price: number }[]
  currency_code?: string
  expected_delivery_date?: string
  notes?: string
  /** One of your designs this fabric is for: it can then be paid with the making. */
  design_id?: string
  /** Where it is dropped: ids only. Left out, it goes to your own warehouse. */
  drop?: DropPayload
}

type QOpts<T> = Omit<UseQueryOptions<T, FetchError, T, QueryKey>, "queryFn" | "queryKey">

export const usePartnerPurchases = (
  params: { limit?: number; offset?: number } = {},
  options?: QOpts<{ purchases: Purchase[]; count: number }>
) => {
  const qs = new URLSearchParams()
  if (params.limit != null) qs.set("limit", String(params.limit))
  if (params.offset != null) qs.set("offset", String(params.offset))
  const { data, ...rest } = useQuery({
    queryKey: partnerPurchasesQueryKeys.list(params),
    queryFn: async () =>
      sdk.client.fetch<{ purchases: Purchase[]; count: number }>(
        `/partners/purchases${qs.toString() ? `?${qs}` : ""}`,
        { method: "GET" }
      ),
    ...options,
  })
  return { ...rest, purchases: data?.purchases ?? [], count: data?.count ?? 0 }
}

export const usePartnerPurchase = (id: string, options?: QOpts<{ purchase: Purchase }>) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerPurchasesQueryKeys.detail(id),
    queryFn: async () =>
      sdk.client.fetch<{ purchase: Purchase }>(`/partners/purchases/${id}`, { method: "GET" }),
    enabled: !!id,
    ...options,
  })
  return { ...rest, purchase: data?.purchase }
}

export const usePurchaseSuppliers = (options?: QOpts<PurchaseSuppliersResponse>) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseSuppliersQueryKeys.list(),
    queryFn: async () =>
      sdk.client.fetch<PurchaseSuppliersResponse>(`/partners/purchases/suppliers`, { method: "GET" }),
    ...options,
  })
  return {
    ...rest,
    producer: data?.producer ?? false,
    has_warehouse: data?.has_warehouse ?? false,
    jyt_fee_percent: data?.jyt_fee_percent ?? 0,
    suppliers: data?.suppliers ?? [],
  }
}

export const useSupplierMaterials = (
  supplierId: string | undefined,
  options?: QOpts<{ materials: SupplierMaterial[] }>
) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseSuppliersQueryKeys.detail(supplierId ?? "", { materials: true }),
    queryFn: async () =>
      sdk.client.fetch<{ materials: SupplierMaterial[] }>(
        `/partners/purchases/suppliers/${supplierId}/materials`,
        { method: "GET" }
      ),
    enabled: !!supplierId,
    ...options,
  })
  return { ...rest, materials: data?.materials ?? [] }
}

export const useCreatePartnerPurchase = (
  options?: UseMutationOptions<{ purchase: Purchase }, FetchError, CreatePurchasePayload>
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) =>
      sdk.client.fetch<{ purchase: Purchase }>(`/partners/purchases`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerPurchasesQueryKeys.all })
      queryClient.invalidateQueries({ queryKey: finishedPriceQueryKeys.all })
      // A new purchase is a delivery on its way to this partner.
      queryClient.invalidateQueries({ queryKey: partnerIncomingDeliveriesQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export { finishedPriceQueryKeys }

/** #2732 S1b — a bill groups purchases; the producer pays the bill once through JYT. */
export const purchaseBillsQueryKeys = queryKeysFactory("partner-purchase-bills" as const)

/** What a card payment will charge: the rupee amount, the rate and its day, and the exact charge. */
export type CardQuote = {
  amount_inr: number
  charge_currency: string
  charged_amount: number
  fx_rate: number
  fx_rate_date: string
  fx_source?: string
}

export type PurchaseBill = {
  id: string
  status: "awaiting_payment" | "deposit_paid" | "paid" | "cancelled"
  currency_code: string
  total: number
  payment_mode: "full" | "deposit"
  deposit_pct: number | null
  paid: number
  /** Part of `total`: what couriers really cost. */
  courier_total?: number
  /** Steps JYT waived: on the bill, no money asked. */
  waived?: number
  /** #2732 S1c-b — taken off the bill by our quality check. */
  credits: number
  /** Money JYT has already sent back. */
  refunded: number
  /** The total less credits: what is owed in all now. */
  owed_total: number
  /** Money JYT still owes back to the producer. */
  refund_due: number
  due_now: { kind: "full" | "deposit" | "balance"; amount: number } | null
  /** #2753 QC — a maker's job on this bill: the balance waits for the producer's quality check. */
  balance_on_hold?: boolean
  pay_link: string | null
  pay_link_reason: string | null
  /** A store that does not sell in rupees may pay by card in this currency; null for rupee stores. */
  card_currency?: string | null
  /** An open card page and the price frozen on it, while it is still good. */
  card_page?: (CardQuote & { url: string; expires_at: string }) | null
  orders: {
    id: string
    status: string
    total_price: number
    /** What this purchase puts on the bill, JYT's fee included. */
    buyer_total?: number
    title?: string | null
    /** Sent straight to this maker, not to your warehouse. */
    deliver_to?: { id: string; name: string | null } | null
    replaces_order_id: string | null
    supplier: { id: string; name: string | null } | null
  }[]
  /** Makers' work on this bill. */
  jobs?: { id: string; status: string; amount: number; inspection?: { price: { amount: number } } | null; quantity: number; design_id: string; maker: { id: string; name: string | null } }[]
  /** JYT's own fabric on this bill. */
  materials?: JytMaterialLine[]
  payments: { id: string; kind: string; amount: number; status: string; paid_at: string | null }[]
  adjustments: {
    id: string
    kind: "credit" | "refund"
    reason: string
    amount: number
    inventory_order_id: string | null
    method: string | null
    reference: string | null
    notes: string | null
    created_at: string
  }[]
  created_at: string
}

export const usePurchaseBill = (id: string | undefined, options?: QOpts<{ bill: PurchaseBill }>) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseBillsQueryKeys.detail(id ?? ""),
    queryFn: async () => sdk.client.fetch<{ bill: PurchaseBill }>(`/partners/purchase-bills/${id}`, { method: "GET" }),
    enabled: !!id,
    ...options,
  })
  return { ...rest, bill: data?.bill }
}

export const invalidateBillAndPurchases = () => {
  queryClient.invalidateQueries({ queryKey: finishedPriceQueryKeys.all })
  queryClient.invalidateQueries({ queryKey: purchaseBillsQueryKeys.all })
  queryClient.invalidateQueries({ queryKey: partnerPurchasesQueryKeys.all })
}

export const useCreatePurchaseBill = (
  options?: UseMutationOptions<
    { bill: PurchaseBill },
    FetchError,
    { purchase_ids: string[]; payment_mode: "full" | "deposit"; deposit_pct?: number }
  >
) =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      sdk.client.fetch<{ bill: PurchaseBill }>(`/partners/purchase-bills`, { method: "POST", body: payload }),
    onSuccess: (data, variables, onMutateResult, context) => {
      invalidateBillAndPurchases()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

export const usePayPurchaseBill = (
  billId: string,
  options?: UseMutationOptions<{ bill: PurchaseBill }, FetchError, void>
) =>
  useMutation({
    ...options,
    mutationFn: async () =>
      sdk.client.fetch<{ bill: PurchaseBill }>(`/partners/purchase-bills/${billId}/pay`, { method: "POST" }),
    onSuccess: (data, variables, onMutateResult, context) => {
      invalidateBillAndPurchases()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

/** A card page for what is due now, in the store's own currency. Takes no input: the server sets the price. */
export const usePayPurchaseBillByCard = (
  billId: string,
  options?: UseMutationOptions<
    { bill: PurchaseBill; card: { url: string; expires_at: string; quote: CardQuote } },
    FetchError,
    void
  >
) =>
  useMutation({
    ...options,
    mutationFn: async () =>
      sdk.client.fetch<{ bill: PurchaseBill; card: { url: string; expires_at: string; quote: CardQuote } }>(
        `/partners/purchase-bills/${billId}/pay-card`,
        { method: "POST" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      invalidateBillAndPurchases()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

export const purchaseDropQueryKeys = queryKeysFactory("partner-purchase-drop" as const)

/** The places a NEW purchase can go: own warehouses, and the makers on a design. */
export const usePurchaseDropOptions = (designId: string | null, options?: QOpts<DropOptions>) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseDropQueryKeys.list({ design: designId ?? "" }),
    queryFn: async () =>
      sdk.client.fetch<DropOptions>(
        `/partners/purchases/drop-options${designId ? `?design_id=${encodeURIComponent(designId)}` : ""}`,
        { method: "GET" }
      ),
    ...options,
  })
  return { ...rest, warehouses: data?.warehouses ?? [], makers: data?.makers ?? [] }
}

/** Where one purchase is going, whether that can change, and what can be picked. */
export const usePurchaseDrop = (id: string, options?: QOpts<PurchaseDrop>) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseDropQueryKeys.detail(id),
    queryFn: async () => sdk.client.fetch<PurchaseDrop>(`/partners/purchases/${id}/drop`, { method: "GET" }),
    ...options,
  })
  return { ...rest, drop: data?.drop, warehouses: data?.warehouses ?? [], makers: data?.makers ?? [] }
}

export const useSetPurchaseDrop = (
  id: string,
  options?: UseMutationOptions<{ purchase: Purchase } & PurchaseDrop, FetchError, DropPayload>
) =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      sdk.client.fetch<{ purchase: Purchase } & PurchaseDrop>(`/partners/purchases/${id}/drop`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: purchaseDropQueryKeys.all })
      queryClient.invalidateQueries({ queryKey: partnerPurchasesQueryKeys.all })
      queryClient.invalidateQueries({ queryKey: partnerIncomingDeliveriesQueryKeys.all })
      options?.onSuccess?.(...args)
    },
  })
