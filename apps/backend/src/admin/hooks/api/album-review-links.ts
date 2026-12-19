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
