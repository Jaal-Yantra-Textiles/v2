import { AdminInventoryLevel } from "@medusajs/types"
import { useMemo } from "react"
import { QueryKey, useQuery, UseQueryOptions } from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { FetchError } from "@medusajs/js-sdk"
import { usePartnerStores } from "./partner-stores"

const PRODUCT_VARIANT_QUERY_KEY = "product_variant" as const
export const productVariantQueryKeys = queryKeysFactory(
  PRODUCT_VARIANT_QUERY_KEY
)

export const useVariants = (
  query?: Record<string, any>,
  options?: Omit<
    UseQueryOptions<any, FetchError, any, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<any>(`/partners/stores/${storeId}/product-variants`, {
        method: "GET",
        query,
      }),
    queryKey: productVariantQueryKeys.list(query),
    enabled: !!storeId && (options?.enabled !== false),
    ...options,
  })

  return { ...data, ...rest }
}

const NO_LEVELS: Record<string, AdminInventoryLevel[]> = {}

/** Where the store holds each of these variants, for the "no stock level here" warnings. */
export const useVariantStockLevels = (
  variantIds: (string | null | undefined)[]
): Record<string, AdminInventoryLevel[]> => {
  const ids = [...new Set(variantIds.filter(Boolean) as string[])].sort()
  const { variants } = useVariants(
    { id: ids, fields: "*inventory.location_levels" },
    ids.length ? undefined : { enabled: false }
  )

  return useMemo(
    () =>
      variants
        ? Object.fromEntries(
            // TODO: inventory kits, as in the admin dashboard
            variants.map((v: any) => [
              v.id,
              v.inventory?.[0]?.location_levels || [],
            ])
          )
        : NO_LEVELS,
    [variants]
  )
}
