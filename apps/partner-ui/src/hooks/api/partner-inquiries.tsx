import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import qs from "qs"

import { sdk, backendUrl } from "../../lib/client/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * #1531 slice 2 — the partner's half of a design inquiry.
 *
 * A design is shown to several partners before anything is ordered: "do you
 * have these colours?", "can you do this GSM?". Until now that lived in
 * WhatsApp threads, so what was asked was unrecoverable a week later.
 */

const PARTNER_INQUIRIES_QUERY_KEY = "partner-inquiries" as const
export const partnerInquiriesQueryKeys = queryKeysFactory(
  PARTNER_INQUIRIES_QUERY_KEY
)

const PARTNER_CAPABILITIES_QUERY_KEY = "partner-capabilities" as const
export const partnerCapabilitiesQueryKeys = queryKeysFactory(
  PARTNER_CAPABILITIES_QUERY_KEY
)

export type InquiryQuestionKind =
  | "yes_no"
  | "colour_select"
  | "number"
  | "text"
  | "photo"

export type InquiryQuestion = {
  id: string
  inquiry_id: string
  /** A spec category — the wizard's steps ARE these. */
  step: string
  order: number
  kind: InquiryQuestionKind
  prompt: string
  /** Swatches for `colour_select`: `{ id, value, hex }`. */
  options?: Array<{ id?: string | null; value: string; hex?: string | null }> | null
  spec_field_ref?: string | null
}

export type InquiryAnswer = {
  id: string
  question_id: string
  value?: unknown
  note?: string | null
  capability_sample_ids?: string[] | null
}

export type InquiryVerdict = "can_make" | "cannot_make" | "with_changes"

/** #2753 S2c — what a producer asks a maker to price. */
export type EstimateFacets = {
  technique: string
  style_text?: string | null
  material?: string | null
  size?: string | null
  quantity: number
  complexity?: "simple" | "moderate" | "complex" | null
  finishes?: string[] | null
  materials?: EstimateMaterial[] | null
  /** To a maker: the producer uses one of `materials`. */
  pick_one_fabric?: boolean
  picked_fabric?: string | null
}

/** The producer reads where it comes from; a maker reads names, metres, and what they supply. */
export type EstimateMaterial = {
  name: string
  metres_per_piece?: number | null
  /** The sample is made in each fabric: how many in this one. */
  pieces?: number
  inventory_item_id?: string | null
  source?: "jyt" | "partner" | "own" | "maker"
  metres?: number | null
  full_metres?: number | null
  you_supply?: boolean
  /** JYT's fabric, as the maker sees it. */
  fabric?: "in_stock" | "woven_to_order" | null
  full_fabric?: "in_stock" | "woven_to_order" | null
  /** Only when the producer picks one of the fabrics: its place in the list, and how it looks. */
  option?: number
  photo?: string | null
  /** Metres of it already with this maker. */
  held_here?: number | null
  your_unit_price?: number | null
}

/** A sample's price as the maker sees it: their own lines, never JYT's share. */
export type MakerSampleLines = {
  /** The part of their extra that comes from the fabric. */
  extra_on_fabric: number
  /** A fabric has no price yet: its part comes on top. */
  fabric_extra_to_come?: boolean
  your_price: number | null
  your_extra: number | null
  pattern: number | null
  you_receive: number | null
}
export type MakerSamplePrice = MakerSampleLines & {
  extra_percent: number
  pattern_usual: number
  pattern_made_before: boolean
  options: Array<MakerSampleLines & { option: number; name: string }> | null
}

export type FullOrderPrice = {
  quantity: number
  unit_price: number
  setup_fee: number
  total: number
  currency_code: string
  lead_time_days: number | null
  /** Still the maker's word today. */
  holds: boolean
  /** Until when. Absent on older servers. */
  firm_until?: string | null
  /** Days it holds from the approval, while the sample is undecided. Null when fewer are left. Absent on older servers. */
  days_if_approved?: number | null
}

/** What the maker's own rate card said when the request arrived. */
export type EstimatePrefill = {
  rate_id: string
  unit: string
  currency_code: string
  unit_price: number
  setup_fee: number
  lead_days: number | null
  fits_quantity: boolean
  total: number | null
}

export type InquiryKind = "questions" | "estimate"

export type MakerFabricOffer = {
  id: string
  name: string
  price_per_metre: number
  metres_per_piece: number
  metres_available: number
  photo_urls: string[]
  replaces_option: number | null
  status: "pending" | "verified" | "rejected"
  /** Why JYT said no. */
  reason: string | null
  /** The approved sample was made in it: only the metres they have can change. */
  fixed: boolean
  /** The producer took it. */
  chosen?: boolean
}

export type InquiryResponse = {
  id: string
  verdict?: InquiryVerdict | null
  lead_time_days?: number | null
  indicative_price?: number | null
  currency_code?: string | null
  notes?: string | null
  quantity?: number | null
  unit?: string | null
  unit_price?: number | null
  setup_fee?: number | null
  firm_until?: string | null
  prefill?: EstimatePrefill | null
  /** On a sample: the card's price for the full order, and what they sent for it. */
  full_prefill?: EstimatePrefill | null
  full_order?: FullOrderPrice | null
  parcel?: PackedParcel | null
  /** #2791 — JYT's share of an accepted estimate, basis points (1500 = 15%). */
  commission_bps?: number | null
  /** On a sample: JYT's share of the full order only. */
  full_order_commission_bps?: number | null
  pattern_fee?: number | null
  /** Null on a request priced without the sample lines. */
  sample_price?: MakerSamplePrice | null
  /** Their own fabric on this request. Absent on older servers. */
  fabric_offer?: MakerFabricOffer | null
  can_offer_fabric?: boolean
  channel?: string
  invited_at?: string | null
  submitted_at?: string | null
}

export type PartnerInquiryListRow = {
  id: string
  design_id: string
  design_name?: string | null
  design_thumbnail?: string | null
  title: string
  brief_note?: string | null
  status: "open" | "closed"
  spec_version?: string | null
  kind?: InquiryKind
  facets?: EstimateFacets | null
  question_count: number
  created_at?: string
  closed_at?: string | null
  response: InquiryResponse
}

export type PartnerInquiryDetail = {
  inquiry: {
    id: string
    design_id: string
    title: string
    brief_note?: string | null
    reference_media_ids?: string[]
    /**
     * The moodboard, resolved to something renderable (#1543).
     *
     * 🔑 Render from THIS, never from `reference_media_ids`. The ids are what
     * is stored; they were returned by the route from the day it was written
     * and nothing could show them, so the partner was asked "can you make
     * this?" while being shown nothing at all.
     */
    reference_media?: CapabilityMedia[] | null
    spec_version?: string | null
    status: "open" | "closed"
    kind?: InquiryKind
    facets?: EstimateFacets | null
    purpose?: "production" | "sample"
    full_quantity?: number | null
    cancelled_at?: string | null
    cancel_reason?: string | null
    /** JYT inspects the pieces: they go to JYT, not to the producer. */
    jyt_inspection?: boolean
    /** A full order that follows a sample this maker made. */
    after_sample?: boolean
    /** A sample was asked for before this order: answer that request. */
    sample_first_request_id?: string | null
    /** This sample stands before a price they already gave. */
    before_earlier_price?: boolean
    created_at?: string
    closed_at?: string | null
  }
  design?: {
    id: string
    name?: string | null
    description?: string | null
    thumbnail_url?: string | null
  } | null
  questions: InquiryQuestion[]
  response: InquiryResponse
  answers: InquiryAnswer[]
}

export type IncomingAnswer = {
  question_id: string
  value?: unknown
  note?: string | null
  capability_sample_ids?: string[]
}

/** A photograph on a sample, resolved to something renderable by the route. */
export type CapabilityMedia = {
  id: string
  url: string
  name?: string | null
  type?: string | null
}

export type CapabilitySample = {
  id: string
  partner_id: string
  title: string
  technique?: string | null
  material?: string | null
  media_file_ids?: string[] | null
  /**
   * 🔑 Render from THIS, never from `media_file_ids`. An id is not a URL —
   * the ids are what is stored, `media` is what the read path resolves them
   * to, and a component that reached for the ids would show empty squares
   * after every reload while looking perfectly correct on the upload itself.
   */
  media?: CapabilityMedia[] | null
  notes?: string | null
  source?: string
  captured_at?: string
}

export const usePartnerInquiries = (
  params?: { status?: "open" | "closed"; limit?: number; offset?: number },
  options?: Omit<
    UseQueryOptions<
      { inquiries: PartnerInquiryListRow[]; count: number },
      FetchError,
      { inquiries: PartnerInquiryListRow[]; count: number },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerInquiriesQueryKeys.list(params),
    queryFn: async () => {
      const q = qs.stringify(params || {}, { skipNulls: true })
      return await sdk.client.fetch<{
        inquiries: PartnerInquiryListRow[]
        count: number
      }>(`/partners/inquiries${q ? `?${q}` : ""}`, { method: "GET" })
    },
    ...options,
  })

  return {
    ...data,
    inquiries: data?.inquiries ?? [],
    count: data?.count ?? 0,
    ...rest,
  }
}

export const usePartnerInquiry = (
  inquiryId: string,
  options?: Omit<
    UseQueryOptions<
      PartnerInquiryDetail,
      FetchError,
      PartnerInquiryDetail,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerInquiriesQueryKeys.detail(inquiryId),
    queryFn: async () =>
      await sdk.client.fetch<PartnerInquiryDetail>(
        `/partners/inquiries/${inquiryId}`,
        { method: "GET" }
      ),
    enabled: !!inquiryId,
    ...options,
  })

  return { ...data, ...rest }
}

/**
 * Autosave one step.
 *
 * 🔑 The server returns the FULL answer set, and it is written straight into
 * the cache rather than merged. A client that merges a partial write into its
 * own copy is a client that can end up disagreeing with the server about what
 * the partner said — and the partner would have no way to see which one is
 * showing.
 */
export const useSavePartnerInquiryAnswers = (
  inquiryId: string,
  options?: UseMutationOptions<
    { answers: InquiryAnswer[]; saved: number },
    FetchError,
    { answers: IncomingAnswer[] }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ answers: InquiryAnswer[]; saved: number }>(
        `/partners/inquiries/${inquiryId}/answers`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({
        queryKey: partnerInquiriesQueryKeys.detail(inquiryId),
      })
      options?.onSuccess?.(...args)
    },
  })
}

/** Offer a fabric of their own, or change the offer. JYT verifies it before the producer sees it. */
export const useOfferOwnFabric = (inquiryId: string) =>
  useMutation<
    { fabric_offer: MakerFabricOffer },
    FetchError,
    Pick<MakerFabricOffer, "name" | "price_per_metre" | "metres_per_piece" | "metres_available" | "photo_urls"> & { replaces_option?: number | null }
  >({
    mutationFn: (body) => sdk.client.fetch(`/partners/inquiries/${inquiryId}/fabric-offer`, { method: "POST", body }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: partnerInquiriesQueryKeys.detail(inquiryId) }),
  })

export const useWithdrawOwnFabric = (inquiryId: string) =>
  useMutation<{ fabric_offer: null }, FetchError, void>({
    mutationFn: () => sdk.client.fetch(`/partners/inquiries/${inquiryId}/fabric-offer`, { method: "DELETE" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: partnerInquiriesQueryKeys.detail(inquiryId) }),
  })

/** Grams and centimetres. */
export type PackedParcel = { weight_grams: number; length: number; breadth: number; height: number }

export const useSubmitPartnerInquiry = (
  inquiryId: string,
  options?: UseMutationOptions<
    { response: InquiryResponse; answers: InquiryAnswer[] },
    FetchError,
    {
      verdict: InquiryVerdict
      lead_time_days?: number | null
      indicative_price?: number | null
      currency_code?: string | null
      notes?: string | null
      /** #2753 S2c — estimate parts; the server computes the total. */
      unit_price?: number | null
      quantity?: number | null
      setup_fee?: number | null
      unit?: string | null
      /** On a sample request: the price for the full order, given with the sample's. */
      full_order?: { unit_price: number; setup_fee?: number | null; lead_time_days?: number | null } | null
      /** On a sample: what the pattern costs. */
      pattern_fee?: number | null
      /** Fabrics of the choice sewn at another price. */
      fabric_prices?: Array<{ option: number; unit_price: number }>
      /** All the pieces, packed. */
      parcel?: PackedParcel | null
      answers?: IncomingAnswer[]
    }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<{
        response: InquiryResponse
        answers: InquiryAnswer[]
      }>(`/partners/inquiries/${inquiryId}/submit`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({
        queryKey: partnerInquiriesQueryKeys.detail(inquiryId),
      })
      await queryClient.invalidateQueries({
        queryKey: partnerInquiriesQueryKeys.lists(),
      })
      options?.onSuccess?.(...args)
    },
  })
}

export const usePartnerCapabilities = (
  params?: { technique?: string; material?: string; limit?: number },
  options?: Omit<
    UseQueryOptions<
      { samples: CapabilitySample[]; count: number },
      FetchError,
      { samples: CapabilitySample[]; count: number },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerCapabilitiesQueryKeys.list(params),
    queryFn: async () => {
      const q = qs.stringify(params || {}, { skipNulls: true })
      return await sdk.client.fetch<{
        samples: CapabilitySample[]
        count: number
      }>(`/partners/capabilities${q ? `?${q}` : ""}`, { method: "GET" })
    },
    ...options,
  })

  return {
    ...data,
    samples: data?.samples ?? [],
    count: data?.count ?? 0,
    ...rest,
  }
}

export const useCreatePartnerCapability = (
  options?: UseMutationOptions<
    { sample: CapabilitySample },
    FetchError,
    {
      title: string
      technique?: string | null
      material?: string | null
      media_file_ids?: string[]
      notes?: string | null
      captured_at?: string | null
    }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ sample: CapabilitySample }>(
        `/partners/capabilities`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({
        queryKey: partnerCapabilitiesQueryKeys.lists(),
      })
      options?.onSuccess?.(...args)
    },
  })
}

/**
 * Upload photographs for a capability sample (#1543).
 *
 * Two steps, not one: this returns `media` ids and URLs, and the caller then
 * creates the SAMPLE with those ids. They are separate because a sample
 * outlives the inquiry that produced it — a partner may attach one they
 * already have rather than take a new photograph — so "upload a file" and
 * "record what this proves" are genuinely different acts.
 *
 * 🔑 `content-type: null` is deliberate. The SDK sets `application/json` by
 * default and the browser must be left to write its own multipart boundary;
 * with the default header the request arrives as a body multer cannot parse
 * and the route reports "No files were uploaded" about files that were
 * definitely sent.
 *
 * The native-fetch fallback mirrors `usePartnerUpload` — mobile browsers have
 * failed the SDK path with an opaque "fetch failed", and a weaver on a phone
 * is exactly who this feature is for.
 */
export const useUploadCapabilityMedia = (
  options?: UseMutationOptions<{ media: CapabilityMedia[] }, FetchError, File[]>
) => {
  return useMutation({
    mutationFn: async (files: File[]) => {
      const { media } = await uploadCapabilityFiles(files)
      return { media: (media ?? []).map(toCapabilityMedia) }
    },
    ...options,
  })
}

/**
 * The upload route answers `{ media_id, name, type, url }` (#1545), but every
 * caller sends `media.map((m) => m.id)` as `media_file_ids`. Reading `id` off
 * that shape gave `[undefined]`, so a sample WITH a photo was always refused
 * ("media_file_ids, 0 is required"). Normalise here so callers keep `id`.
 */
const toCapabilityMedia = (m: any): CapabilityMedia => ({
  ...m,
  id: m.id ?? m.media_id,
})

const uploadCapabilityFiles = async (
  files: File[]
): Promise<{ media: CapabilityMedia[] }> => {
  const form = new FormData()
  files.forEach((file) => form.append("files", file))

  try {
    return await sdk.client.fetch<{ media: CapabilityMedia[] }>(
      "/partners/capabilities/uploads",
      {
        method: "POST",
        body: form,
        headers: { "content-type": null } as any,
      }
    )
  } catch (sdkError: any) {
    const isNetworkError =
      sdkError?.message === "fetch failed" ||
      sdkError?.message === "Failed to fetch" ||
      sdkError?.message?.includes("network")
    if (!isNetworkError) throw sdkError

    const token = (sdk as any).client?.token || null
    const headers: Record<string, string> = {}
    if (token) headers["Authorization"] = `Bearer ${token}`

    const res = await fetch(
      `${backendUrl.replace(/\/$/, "")}/partners/capabilities/uploads`,
      { method: "POST", headers, body: form, credentials: "include" }
    )
    if (!res.ok) {
      const body = await res.text().catch(() => "Upload failed")
      const err: any = new Error(body)
      err.status = res.status
      throw err
    }
    return res.json() as Promise<{ media: CapabilityMedia[] }>
  }
}
