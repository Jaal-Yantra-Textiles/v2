import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import {
  InfiniteData,
  QueryKey,
  UseInfiniteQueryOptions,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { useInfiniteList } from "../use-infinite-list"

const TAGS_QUERY_KEY = "tags" as const
export const productTagsQueryKeys = queryKeysFactory(TAGS_QUERY_KEY)

export const useProductTag = (
  id: string,
  query?: HttpTypes.AdminProductTagParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductTagResponse,
      FetchError,
      HttpTypes.AdminProductTagResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: productTagsQueryKeys.detail(id, query),
    queryFn: async () =>
      sdk.client.fetch<HttpTypes.AdminProductTagResponse>(
        `/partners/product-tags/${id}`,
        { method: "GET" }
      ),
    ...options,
  })

  return { ...data, ...rest }
}

export const useProductTags = (
  query?: HttpTypes.AdminProductTagListParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductTagListResponse,
      FetchError,
      HttpTypes.AdminProductTagListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: productTagsQueryKeys.list(query),
    queryFn: async () =>
      sdk.client.fetch<HttpTypes.AdminProductTagListResponse>(
        "/partners/product-tags",
        { method: "GET", query }
      ),
    ...options,
  })

  return { ...data, ...rest }
}

export const useInfiniteProductTags = (
  query?: Omit<HttpTypes.AdminProductTagListParams, "offset" | "limit"> & {
    limit?: number
  },
  options?: Omit<
    UseInfiniteQueryOptions<
      HttpTypes.AdminProductTagListResponse,
      FetchError,
      InfiniteData<HttpTypes.AdminProductTagListResponse, number>,
      QueryKey,
      number
    >,
    "queryFn" | "queryKey" | "initialPageParam" | "getNextPageParam"
  >
) => {
  return useInfiniteList<
    HttpTypes.AdminProductTagListResponse,
    HttpTypes.AdminProductTagListParams,
    FetchError,
    QueryKey
  >({
    queryKey: (params) => productTagsQueryKeys.list(params),
    // Partner-ui: partner route, not upstream's sdk.admin.productTag.list
    queryFn: (params) =>
      sdk.client.fetch<HttpTypes.AdminProductTagListResponse>(
        "/partners/product-tags",
        { method: "GET", query: params }
      ),
    query,
    options,
  })
}

export const useCreateProductTag = (
  _query?: HttpTypes.AdminProductTagParams,
  options?: UseMutationOptions<
    HttpTypes.AdminProductTagResponse,
    FetchError,
    HttpTypes.AdminCreateProductTag
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async (data) =>
      sdk.client.fetch<HttpTypes.AdminProductTagResponse>(
        "/partners/product-tags",
        { method: "POST", body: data }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productTagsQueryKeys.lists(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useUpdateProductTag = (
  id: string,
  query?: HttpTypes.AdminProductTagParams,
  options?: UseMutationOptions<
    HttpTypes.AdminProductTagResponse,
    FetchError,
    HttpTypes.AdminUpdateProductTag
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async (data) =>
      sdk.client.fetch<HttpTypes.AdminProductTagResponse>(
        `/partners/product-tags/${id}`,
        { method: "POST", body: data }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productTagsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: productTagsQueryKeys.detail(data.product_tag.id, query),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useDeleteProductTag = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminProductTagDeleteResponse,
    FetchError,
    void
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async () =>
      sdk.client.fetch<HttpTypes.AdminProductTagDeleteResponse>(
        `/partners/product-tags/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productTagsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: productTagsQueryKeys.detail(id),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}
