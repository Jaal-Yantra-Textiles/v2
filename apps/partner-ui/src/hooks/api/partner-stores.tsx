import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import qs from "qs"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

const PARTNER_STORES_QUERY_KEY = "partner-stores" as const
export const partnerStoresQueryKeys = queryKeysFactory(PARTNER_STORES_QUERY_KEY)

export type PartnerStore = Record<string, any> & {
  id: string
  name?: string | null
}

export const useCreatePartnerStore = (
  options?: UseMutationOptions<PartnerStore, FetchError, PartnerStoreCreatePayload>
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) => {
      return await sdk.client.fetch<PartnerStore>(`/partners/stores`, {
        method: "POST",
        body: payload,
      })
    },
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: partnerStoresQueryKeys.details(),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export type PartnerStoresResponse = {
  partner_id: string
  count: number
  stores: PartnerStore[]
}

export type PartnerStoreCreatePayload = {
  store: {
    name: string
    supported_currencies: Array<{ currency_code: string; is_default: boolean }>
    metadata?: Record<string, unknown>
  }
  sales_channel?: {
    name: string
    description?: string
  }
  region?: {
    name: string
    currency_code: string
    countries: string[]
  }
  location?: {
    name: string
    address: {
      address_1: string
      city?: string
      province?: string
      postal_code?: string
      country_code: string
      phone?: string
    }
  }
}

const fetchPartnerStores = async (): Promise<PartnerStoresResponse> => {
  const response = await sdk.client.fetch<PartnerStoresResponse>(
    "/partners/stores",
    {
      method: "GET",
    }
  )

  return response
}

export const usePartnerStores = (
  options?: Omit<
    UseQueryOptions<
      PartnerStoresResponse,
      FetchError,
      PartnerStoresResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerStoresQueryKeys.details(),
    queryFn: fetchPartnerStores,
    ...options,
  })

  return {
    ...data,
    stores: data?.stores ?? [],
    ...rest,
  }
}

export type PartnerStoreUpdatePayload = {
  name?: string
  supported_currencies?: Array<{ currency_code: string; is_default?: boolean }>
  default_sales_channel_id?: string | null
  default_region_id?: string | null
  default_location_id?: string | null
  metadata?: Record<string, any>
}

export const useUpdatePartnerStore = (
  storeId: string,
  options?: UseMutationOptions<{ store: PartnerStore }, FetchError, PartnerStoreUpdatePayload>
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) => {
      return await sdk.client.fetch<{ store: PartnerStore }>(
        `/partners/stores/${storeId}`,
        { method: "POST", body: payload }
      )
    },
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: partnerStoresQueryKeys.details(),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

export const usePartnerStoresQueryString = (params?: Record<string, any>) => {
  const query = qs.stringify(params || {}, { skipNulls: true })
  return query ? `?${query}` : ""
}
