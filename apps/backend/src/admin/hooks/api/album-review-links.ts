import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/** #2909 — ask a partner about a media folder's photos (spinning + ₹ ranges). */

export type AlbumReviewSpinning = "mill_spun" | "hand_spun" | "not_sure"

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
  } | null
}

export type AlbumReviewLink = {
  id: string
  folder_id: string
  partner_id: string | null
  partner_name: string | null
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
  label?: string
  expires_in_days?: number
  send_whatsapp?: boolean
}

export type CreateAlbumReviewLinkResponse = {
  url: string
  photo_count: number
  partner: { id: string; name: string }
  whatsapp: { sent: boolean; reason?: string } | null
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
  price_from?: "none" | "retail_min" | "retail_max" | "wholesale_min" | "wholesale_max"
}

export type DraftAlbumProductsResponse = {
  preview: boolean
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
