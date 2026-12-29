import { FetchError } from "@medusajs/js-sdk"
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query"
import qs from "qs"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { uploadPartnerMedia } from "./partner-media-upload"
import { partnerDesignsQueryKeys } from "./partner-designs"
import { productsQueryKeys } from "./products"

/**
 * The partner's own media library (#3062 slice 5, #3116): their files, their
 * folders, and where each file is used. Lives on JYT for every partner, a
 * dedicated store included (lib/client/instance-routes).
 */

export type MediaFile = {
  id: string
  file_name: string
  original_name: string
  title: string | null
  alt_text: string | null
  file_path: string
  file_size: number
  file_type: "image" | "video" | "audio" | "document" | "archive" | "other"
  mime_type: string
  extension: string
  folder_id: string | null
  created_at: string
}

export type MediaFolder = {
  id: string
  name: string
  path: string
  parent_folder_id: string | null
}

export type AttachTarget = "design" | "production_run" | "product"

export type MediaUse = {
  type: AttachTarget | "storefront"
  id: string
  name: string
  /** Put there from the library, so it can be taken off here. */
  attached: boolean
}

export type MediaFilters = { q?: string; folder_id?: string; file_type?: string }

const mediaKeys = queryKeysFactory("partner-media")
const folderKeys = queryKeysFactory("partner-media-folders")

const PAGE = 48

type MediaPage = { media_files: MediaFile[]; count: number; offset: number; limit: number }

export const useMediaFiles = (filters: MediaFilters) => {
  const query = useInfiniteQuery<MediaPage, FetchError>({
    queryKey: mediaKeys.list(filters),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      sdk.client.fetch<MediaPage>(
        `/partners/media?${qs.stringify({ ...filters, limit: PAGE, offset: pageParam }, { skipNulls: true })}`
      ),
    getNextPageParam: (_last, pages) => {
      const got = pages.reduce((n, p) => n + p.media_files.length, 0)
      const last = pages[pages.length - 1]
      return last.media_files.length && got < last.count ? got : undefined
    },
  })
  return {
    ...query,
    files: query.data?.pages.flatMap((p) => p.media_files) ?? [],
    count: query.data?.pages[0]?.count ?? 0,
  }
}

export const useMediaFile = (id: string) => {
  const { data, ...rest } = useQuery<{ media_file: MediaFile; uses: MediaUse[] }, FetchError>({
    queryKey: mediaKeys.detail(id),
    queryFn: () => sdk.client.fetch(`/partners/media/${id}`),
  })
  return { file: data?.media_file, uses: data?.uses ?? [], ...rest }
}

export const useMediaFolders = () => {
  const { data, ...rest } = useQuery<{ folders: MediaFolder[] }, FetchError>({
    queryKey: folderKeys.lists(),
    queryFn: () => sdk.client.fetch(`/partners/media-folders`),
  })
  return { folders: data?.folders ?? [], ...rest }
}

const refreshMedia = () => queryClient.invalidateQueries({ queryKey: mediaKeys.all })
const refreshFolders = () => queryClient.invalidateQueries({ queryKey: folderKeys.all })

/** Upload one file to storage, then file it in the library. */
export const uploadToLibrary = async (
  file: File,
  folderId: string | null,
  onProgress?: (pct: number) => void
): Promise<MediaFile> => {
  const up = await uploadPartnerMedia(file, onProgress)
  const { media_file } = await sdk.client.fetch<{ media_file: MediaFile }>(`/partners/media`, {
    method: "POST",
    body: { url: up.url, name: up.name, mime_type: up.type, size: up.size, folder_id: folderId },
  })
  await refreshMedia()
  return media_file
}

export const useMoveMedia = (id: string) =>
  useMutation<unknown, FetchError, string | null>({
    mutationFn: (folder_id) =>
      sdk.client.fetch(`/partners/media/${id}/move`, { method: "POST", body: { folder_id } }),
    onSuccess: refreshMedia,
  })

export const useDeleteMedia = (id: string) =>
  useMutation<unknown, FetchError, { evenIfUsed: boolean }>({
    mutationFn: ({ evenIfUsed }) =>
      sdk.client.fetch(`/partners/media/${id}${evenIfUsed ? "?even_if_used=true" : ""}`, { method: "DELETE" }),
    onSuccess: () => {
      // Not the open file itself: reading it again would only answer 404.
      queryClient.removeQueries({ queryKey: mediaKeys.detail(id) })
      return queryClient.invalidateQueries({ queryKey: mediaKeys.lists() })
    },
  })

export type AttachInput = { target_type: AttachTarget; target_id: string; store_id?: string }

/** The record's own page shows the photo too, so its cache goes with ours. */
const refreshAfterAttach = () =>
  Promise.all([
    refreshMedia(),
    queryClient.invalidateQueries({ queryKey: partnerDesignsQueryKeys.all }),
    queryClient.invalidateQueries({ queryKey: productsQueryKeys.all }),
  ])

export const useAttachMedia = (id: string) =>
  useMutation<{ created: boolean }, FetchError, AttachInput>({
    mutationFn: (body) => sdk.client.fetch(`/partners/media/${id}/attach`, { method: "POST", body }),
    onSuccess: refreshAfterAttach,
  })

export const useDetachMedia = (id: string) =>
  useMutation<unknown, FetchError, { target_type: AttachTarget; target_id: string }>({
    mutationFn: (body) => sdk.client.fetch(`/partners/media/${id}/detach`, { method: "POST", body }),
    onSuccess: refreshAfterAttach,
  })

export const useCreateMediaFolder = () =>
  useMutation<{ folder: MediaFolder }, FetchError, { name: string; parent_folder_id: string | null }>({
    mutationFn: (body) => sdk.client.fetch(`/partners/media-folders`, { method: "POST", body }),
    onSuccess: refreshFolders,
  })

export const useUpdateMediaFolder = (id: string) =>
  useMutation<{ folder: MediaFolder }, FetchError, { name?: string; parent_folder_id?: string | null }>({
    mutationFn: (body) => sdk.client.fetch(`/partners/media-folders/${id}`, { method: "POST", body }),
    onSuccess: refreshFolders,
  })

export const useDeleteMediaFolder = (id: string) =>
  useMutation<unknown, FetchError, void>({
    mutationFn: () => sdk.client.fetch(`/partners/media-folders/${id}`, { method: "DELETE" }),
    onSuccess: refreshFolders,
  })
