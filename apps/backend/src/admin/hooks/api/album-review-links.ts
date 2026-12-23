import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/** #2909 — ask a partner about a media folder's photos (spinning + ₹ ranges). */

export type AlbumReviewSpinning = "mill_spun" | "hand_spun" | "not_sure"
/** What the photos show: per-piece questions, or fabric (₹ per metre, metres, width, fibre). */
export type AlbumReviewKind = "piece" | "fabric"

export type AlbumReviewCard = {
  key: string
  photos: { id: string; url: string; name: string | null }[]
  answered: boolean
  answer: {
    spinning: AlbumReviewSpinning | null
    wholesale_min: number | null
    wholesale_max: number | null
    retail_min: number | null
    retail_max: number | null
    note: string | null
    updated_at: string | null
    // Fabric links.
    fibre?: string | null
    width?: number | null
    width_unit?: "cm" | "inch" | null
    metres_available?: number | null
    price_per_metre?: number | null
    min_length_m?: number | null
  } | null
}

export type AlbumReviewLink = {
  id: string
  folder_id: string
  partner_id: string | null
  partner_name: string | null
  kind?: AlbumReviewKind
  label: string | null
  expires_at: string | null
  revoked_at: string | null
  sent_at: string | null
  usable: boolean
  created_at: string
  photo_count: number
  cards: AlbumReviewCard[]
  answered_cards: number
}

export type CreateAlbumReviewLinkInput = {
  partner_id: string
  kind?: AlbumReviewKind
  label?: string
  expires_in_days?: number
  send_whatsapp?: boolean
  notify_app?: boolean
}

export type CreateAlbumReviewLinkResponse = {
  url: string
  photo_count: number
  partner: { id: string; name: string }
  whatsapp: { sent: boolean; reason?: string } | null
  /** The app notification was written (not: a phone showed it). */
  app_notified?: boolean
}

const key = (folderId: string) => ["album_review_links", folderId] as const

export const useAlbumReviewLinks = (folderId: string) => {
  const { data, ...rest } = useQuery<{ review_links: AlbumReviewLink[] }, FetchError>({
    queryKey: key(folderId),
    queryFn: () =>
      sdk.client.fetch(`/admin/medias/folders/${folderId}/review-links`, { method: "GET" }),
  })
  return { links: data?.review_links ?? [], ...rest }
}

export const useCreateAlbumReviewLink = (folderId: string) => {
  const qc = useQueryClient()
  return useMutation<CreateAlbumReviewLinkResponse, FetchError, CreateAlbumReviewLinkInput>({
    mutationFn: (body) =>
      sdk.client.fetch(`/admin/medias/folders/${folderId}/review-links`, { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(folderId) }),
  })
}

export const useRevokeAlbumReviewLink = (folderId: string) => {
  const qc = useQueryClient()
  return useMutation<unknown, FetchError, string>({
    mutationFn: (linkId) =>
      sdk.client.fetch(`/admin/medias/folders/${folderId}/review-links/${linkId}`, {
        method: "DELETE",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(folderId) }),
  })
}

export type DraftAlbumProductsInput = {
  linkId: string
  preview: boolean
  price_from?: "none" | "retail_min" | "retail_max" | "wholesale_min" | "wholesale_max" | "price_per_metre"
  /** Put the drafts in the link partner's own store sales channel. */
  to_partner_store?: boolean
}

export type DraftAlbumProductsResponse = {
  preview: boolean
  kind?: AlbumReviewKind
  /** Where the drafts go; null = no sales channel. */
  store?: { partner_id: string; store_id: string; store_name: string | null; sales_channel_id: string } | null
  to_create: number
  /** Of the pieces to make, how many have a textile photo analysis to title them. */
  with_analysis: number
  created: { product_id: string; title: string; piece: number }[]
  plan: { card_key: string; piece: number; title: string; images: string[]; price_inr: number | null; skipped?: string; product_id?: string }[]
}

/** #2909 — answered pieces → draft products (preview first). */
export const useDraftAlbumProducts = (folderId: string) => {
  const qc = useQueryClient()
  return useMutation<DraftAlbumProductsResponse, FetchError, DraftAlbumProductsInput>({
    mutationFn: ({ linkId, ...body }) =>
      sdk.client.fetch(`/admin/medias/folders/${folderId}/review-links/${linkId}/draft-products`, {
        method: "POST",
        body,
      }),
    onSuccess: (out) => {
      if (!out.preview) qc.invalidateQueries({ queryKey: key(folderId) })
    },
  })
}
