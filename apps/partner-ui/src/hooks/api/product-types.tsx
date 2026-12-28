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

const PRODUCT_TYPES_QUERY_KEY = "product_types" as const
export const productTypesQueryKeys = queryKeysFactory(PRODUCT_TYPES_QUERY_KEY)

export const useProductType = (
  id: string,
  _query?: HttpTypes.AdminProductTypeParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductTypeResponse,
      FetchError,
      HttpTypes.AdminProductTypeResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<HttpTypes.AdminProductTypeResponse>(
        `/partners/product-types/${id}`,
        { method: "GET" }
      ),
    queryKey: productTypesQueryKeys.detail(id),
    ...options,
  })

  return { ...data, ...rest }
}

export const useProductTypes = (
  query?: HttpTypes.AdminProductTypeListParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductTypeListResponse,
      FetchError,
      HttpTypes.AdminProductTypeListResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<HttpTypes.AdminProductTypeListResponse>(
        "/partners/product-types",
        { method: "GET", query }
      ),
    queryKey: productTypesQueryKeys.list(query),
    ...options,
  })

  return { ...data, ...rest }
}

export const useInfiniteProductTypes = (
  query?: Omit<HttpTypes.AdminProductTypeListParams, "offset" | "limit"> & {
    limit?: number
  },
  options?: Omit<
    UseInfiniteQueryOptions<
      HttpTypes.AdminProductTypeListResponse,
      FetchError,
      InfiniteData<HttpTypes.AdminProductTypeListResponse, number>,
      QueryKey,
      number
    >,
    "queryFn" | "queryKey" | "initialPageParam" | "getNextPageParam"
  >
) => {
  return useInfiniteList<
    HttpTypes.AdminProductTypeListResponse,
    HttpTypes.AdminProductTypeListParams,
    FetchError,
    QueryKey
  >({
    queryKey: (params) => productTypesQueryKeys.list(params),
    // Partner-ui: partner route, not upstream's sdk.admin.productType.list
    queryFn: (params) =>
      sdk.client.fetch<HttpTypes.AdminProductTypeListResponse>(
        "/partners/product-types",
        { method: "GET", query: params }
      ),
    query,
    options,
  })
}

export const useCreateProductType = (
  options?: UseMutationOptions<
    { product_type: HttpTypes.AdminProductType },
    FetchError,
    HttpTypes.AdminCreateProductType
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<{ product_type: HttpTypes.AdminProductType }>(
        "/partners/product-types",
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: productTypesQueryKeys.lists() })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useUpdateProductType = (
  id: string,
  options?: UseMutationOptions<
    { product_type: HttpTypes.AdminProductType },
    FetchError,
    HttpTypes.AdminUpdateProductType
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<{ product_type: HttpTypes.AdminProductType }>(
        `/partners/product-types/${id}`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productTypesQueryKeys.detail(id),
      })
      queryClient.invalidateQueries({ queryKey: productTypesQueryKeys.lists() })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useDeleteProductType = (
  id: string,
  options?: UseMutationOptions<
    { id: string; object: string; deleted: boolean },
    FetchError,
    void
  >
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.client.fetch<{ id: string; object: string; deleted: boolean }>(
        `/partners/product-types/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productTypesQueryKeys.detail(id),
      })
      queryClient.invalidateQueries({ queryKey: productTypesQueryKeys.lists() })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}
