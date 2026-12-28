import { FetchError } from "@medusajs/js-sdk"
import {
  AdminSalesChannelResponse,
  HttpTypes,
} from "@medusajs/types"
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
import { productsQueryKeys } from "./products"
import { usePartnerStores } from "./partner-stores"

const SALES_CHANNELS_QUERY_KEY = "sales-channels" as const
export const salesChannelsQueryKeys = queryKeysFactory(SALES_CHANNELS_QUERY_KEY)

export const useSalesChannel = (
  id: string,
  options?: Omit<
    UseQueryOptions<
      { sales_channel: any },
      FetchError,
      { sales_channel: any },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryKey: salesChannelsQueryKeys.detail(id),
    queryFn: async () =>
      sdk.client.fetch<{ sales_channel: any }>(
        `/partners/stores/${storeId}/sales-channels/${id}`,
        { method: "GET" }
      ),
    ...options,
    enabled: !!storeId && (options?.enabled !== false),
  })

  return { ...data, ...rest }
}

export const useSalesChannels = (
  query?: HttpTypes.AdminSalesChannelListParams,
  options?: Omit<
    UseQueryOptions<
      { sales_channels: any[]; count: number },
      FetchError,
      { sales_channels: any[]; count: number },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<{ sales_channels: any[]; count: number }>(
        `/partners/stores/${storeId}/sales-channels`,
        { method: "GET" }
      ),
    queryKey: salesChannelsQueryKeys.list(query),
    ...options,
    enabled: !!storeId && (options?.enabled !== false),
  })

  return { ...data, ...rest }
}

export const useCreateSalesChannel = (
  options?: UseMutationOptions<
    { sales_channel: any },
    FetchError,
    HttpTypes.AdminCreateSalesChannel
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<{ sales_channel: any }>(
        `/partners/stores/${storeId}/sales-channels`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useUpdateSalesChannel = (
  id: string,
  options?: UseMutationOptions<
    { sales_channel: any },
    FetchError,
    HttpTypes.AdminUpdateSalesChannel
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<{ sales_channel: any }>(
        `/partners/stores/${storeId}/sales-channels/${id}`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(id),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useDeleteSalesChannel = (
  id: string,
  options?: UseMutationOptions<
    { id: string; object: string; deleted: boolean },
    FetchError,
    void
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.client.fetch<{ id: string; object: string; deleted: boolean }>(
        `/partners/stores/${storeId}/sales-channels/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(id),
      })

      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useDeleteSalesChannelLazy = (
  options?: UseMutationOptions<
    { id: string; object: string; deleted: boolean },
    FetchError,
    string
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (id: string) =>
      sdk.client.fetch<{ id: string; object: string; deleted: boolean }>(
        `/partners/stores/${storeId}/sales-channels/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(variables),
      })

      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.all,
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useSalesChannelRemoveProducts = (
  id: string,
  options?: UseMutationOptions<
    AdminSalesChannelResponse,
    FetchError,
    HttpTypes.AdminBatchLink["remove"]
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<AdminSalesChannelResponse>(
        `/partners/stores/${storeId}/sales-channels/${id}/products/batch`,
        { method: "POST", body: { remove: payload } }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(id),
      })

      for (const product of variables || []) {
        queryClient.invalidateQueries({
          queryKey: productsQueryKeys.detail(product),
        })
      }

      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const useSalesChannelAddProducts = (
  id: string,
  options?: UseMutationOptions<
    AdminSalesChannelResponse,
    FetchError,
    HttpTypes.AdminBatchLink["add"]
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.client.fetch<AdminSalesChannelResponse>(
        `/partners/stores/${storeId}/sales-channels/${id}/products/batch`,
        { method: "POST", body: { add: payload } }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(id),
      })

      for (const product of variables || []) {
        queryClient.invalidateQueries({
          queryKey: productsQueryKeys.detail(product),
        })
      }

      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}
