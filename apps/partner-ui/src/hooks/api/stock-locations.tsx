import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"

import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { fulfillmentProvidersQueryKeys } from "./fulfillment-providers"
import { usePartnerStores } from "./partner-stores"

const STOCK_LOCATIONS_QUERY_KEY = "stock_locations" as const
export const stockLocationsQueryKeys = queryKeysFactory(
  STOCK_LOCATIONS_QUERY_KEY
)

export const useStockLocation = (
  id: string,
  query?: HttpTypes.SelectParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminStockLocationResponse,
      FetchError,
      HttpTypes.AdminStockLocationResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<HttpTypes.AdminStockLocationResponse>(
        `/partners/stores/${storeId}/locations/${id}`,
        { method: "GET" }
      ),
    queryKey: stockLocationsQueryKeys.detail(id, query),
    ...options,
    // MUST come after the spread. A caller passing `{ enabled: true }`
    // used to clobber the `!!storeId` guard, firing a request at the
    // literal URL `/partners/stores/undefined/locations/:id` — which the
    // backend answers 401 ("Store undefined is not associated with this
    // partner"). Storeless partners are legitimate: work orders are owned
    // through the partner↔order link and need no store (see PR #1158).
    enabled: !!storeId && (options?.enabled !== false),
  })

  return { ...data, ...rest }
}

export const useStockLocations = (
  query?: HttpTypes.AdminStockLocationListParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminStockLocationListResponse,
      FetchError,
      HttpTypes.AdminStockLocationListResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<HttpTypes.AdminStockLocationListResponse>(
        `/partners/stores/${storeId}/locations`,
        { method: "GET" }
      ),
    queryKey: stockLocationsQueryKeys.list(query),
    ...options,
    // After the spread — same clobbering hazard as useStockLocation above.
    enabled: !!storeId && (options?.enabled !== false),
  })

  return { ...data, ...rest }
}

export const useCreateStockLocation = (
  options?: UseMutationOptions<
    HttpTypes.AdminStockLocationResponse,
    FetchError,
    HttpTypes.AdminCreateStockLocation
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminStockLocationResponse>(
        `/partners/stores/${storeId}/locations`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.lists(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useUpdateStockLocation = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminStockLocationResponse,
    FetchError,
    HttpTypes.AdminUpdateStockLocation
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminStockLocationResponse>(
        `/partners/stores/${storeId}/locations/${id}`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.details(),
      })
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.lists(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useUpdateStockLocationSalesChannels = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminStockLocationResponse,
    FetchError,
    HttpTypes.AdminUpdateStockLocationSalesChannels
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminStockLocationResponse>(
        `/partners/stores/${storeId}/locations/${id}/sales-channels`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.details(),
      })
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.lists(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useDeleteStockLocation = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminStockLocationDeleteResponse,
    FetchError,
    void
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.client.fetch<HttpTypes.AdminStockLocationDeleteResponse>(
        `/partners/stores/${storeId}/locations/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.lists(),
      })
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.detail(id),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useCreateStockLocationFulfillmentSet = (
  locationId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminStockLocationResponse,
    FetchError,
    HttpTypes.AdminCreateStockLocationFulfillmentSet
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminStockLocationResponse>(
        `/partners/stores/${storeId}/locations/${locationId}/fulfillment-sets`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useUpdateStockLocationFulfillmentProviders = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminStockLocationResponse,
    FetchError,
    HttpTypes.AdminBatchLink
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<HttpTypes.AdminStockLocationResponse>(
        `/partners/stores/${storeId}/locations/${id}/fulfillment-providers`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: stockLocationsQueryKeys.details(),
      })
      await queryClient.invalidateQueries({
        queryKey: fulfillmentProvidersQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}
