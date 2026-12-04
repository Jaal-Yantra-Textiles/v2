import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import {
  QueryKey,
  useMutation,
  UseMutationOptions,
  useQuery,
  UseQueryOptions,
} from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { inventoryItemsQueryKeys } from "./inventory.tsx"
import { usePartnerStores } from "./partner-stores"

const PRODUCTS_QUERY_KEY = "products" as const
export const productsQueryKeys = queryKeysFactory(PRODUCTS_QUERY_KEY)

const VARIANTS_QUERY_KEY = "product_variants" as const
export const variantsQueryKeys = queryKeysFactory(VARIANTS_QUERY_KEY)

const OPTIONS_QUERY_KEY = "product_options" as const
export const optionsQueryKeys = queryKeysFactory(OPTIONS_QUERY_KEY)

const ARTISAN_DETAIL_QUERY_KEY = "artisan_product_detail" as const
export const artisanDetailQueryKeys = queryKeysFactory(ARTISAN_DETAIL_QUERY_KEY)

// #859 S3 (#862): the partner-editable made-to-order / maker-story detail.
export type ArtisanProductDetail = {
  id?: string
  product_id?: string
  made_to_order?: boolean | null
  lead_time_days?: number | null
  lead_time_label?: string | null
  min_order_quantity?: number | null
  maker_story?: string | null
  /** #2732: process / workshop photos. */
  production_photos?: string[] | null
} | null

export const useCreateProductOption = (
  productId: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload: HttpTypes.AdminCreateProductOption) =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/options`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: optionsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useUpdateProductOption = (
  productId: string,
  optionId: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload: HttpTypes.AdminUpdateProductOption) =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/options/${optionId}`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: optionsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: optionsQueryKeys.detail(optionId),
      })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useDeleteProductOption = (
  productId: string,
  optionId: string,
  options?: UseMutationOptions<any, FetchError, void>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/options/${optionId}`,
        { method: "DELETE" }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: optionsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: optionsQueryKeys.detail(optionId),
      })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useProductVariant = (
  productId: string,
  variantId: string,
  query?: HttpTypes.AdminProductVariantParams,
  options?: Omit<
    UseQueryOptions<
      { variant: any },
      FetchError,
      { variant: any },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { enabled: callerEnabled, ...restOptions } = options || {}
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<{ variant: any }>(
        `/partners/stores/${storeId}/products/${productId}/variants/${variantId}`,
        { method: "GET" }
      ),
    queryKey: variantsQueryKeys.detail(variantId, query),
    enabled: !!storeId && callerEnabled !== false,
    ...restOptions,
  })

  return { ...data, ...rest }
}

export const useProductVariants = (
  productId: string,
  query?: HttpTypes.AdminProductVariantParams,
  options?: Omit<
    UseQueryOptions<
      { variants: any[]; count: number },
      FetchError,
      { variants: any[]; count: number },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<{ variants: any[]; count: number }>(
        `/partners/stores/${storeId}/products/${productId}/variants`,
        { method: "GET" }
      ),
    queryKey: variantsQueryKeys.list({ productId, ...query }),
    enabled: !!storeId && (options?.enabled !== false),
    ...options,
  })

  return { ...data, ...rest }
}

export const useCreateProductVariant = (
  productId: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload: HttpTypes.AdminCreateProductVariant) =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/variants`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useUpdateProductVariant = (
  productId: string,
  variantId: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload: HttpTypes.AdminUpdateProductVariant) =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/variants/${variantId}`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variantId),
      })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useUpdateProductVariantsBatch = (
  productId: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (
      payload: HttpTypes.AdminBatchProductVariantRequest["update"]
    ) =>
      sdk.client.fetch<any>(
        // `?fields=id` — this mutation DISCARDS the response body. `onSuccess`
        // below takes no data argument; it invalidates three query keys and the
        // pricing screen navigates away, so the grid re-renders from the
        // refetch, never from this response.
        //
        // The server pays for that body: re-reading the written variants was
        // 377ms-6002ms across prod samples, and 15977ms of a 16364ms request at
        // its worst (#1370). Asking for `id` alone skips the price-set and
        // options expansions that nothing here reads.
        //
        // ⚠️ Update-only on purpose. A CREATE batch must keep the full field
        // set — the client cannot know the new variant and price ids otherwise.
        //
        // `fields=id` does NOT starve the FX fanout: the server appends
        // `price_set.prices.id` to any narrowed set (`withPriceIds`), so the
        // invariant does not depend on this query string staying correct.
        `/partners/stores/${storeId}/products/${productId}/variants/batch?fields=id`,
        { method: "POST", body: { update: payload } }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.details() })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useProductVariantsInventoryItemsBatch = (
  productId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminBatchProductVariantInventoryItemResponse,
    FetchError,
    HttpTypes.AdminBatchProductVariantInventoryItemRequest
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminBatchProductVariantInventoryItemResponse>(
        `/partners/stores/${storeId}/products/${productId}/variants/inventory-items/batch`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.details() })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useDeleteVariant = (
  productId: string,
  variantId: string,
  options?: UseMutationOptions<any, FetchError, void>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/variants/${variantId}`,
        { method: "DELETE" }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variantId),
      })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useDeleteVariantLazy = (
  productId: string,
  options?: UseMutationOptions<
    any,
    FetchError,
    { variantId: string }
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: ({ variantId }) =>
      sdk.client.fetch<any>(
        `/partners/stores/${storeId}/products/${productId}/variants/${variantId}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variables.variantId),
      })
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useProduct = (
  id: string,
  query?: Record<string, any>,
  options?: Omit<
    UseQueryOptions<
      { product: any },
      FetchError,
      { product: any },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { enabled: callerEnabled, ...restOptions } = options || {}
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<{ product: any }>(
        `/partners/stores/${storeId}/products/${id}`,
        { method: "GET" }
      ),
    queryKey: productsQueryKeys.detail(id, query),
    enabled: !!storeId && callerEnabled !== false,
    ...restOptions,
  })

  return { ...data, ...rest }
}

export const useProducts = (
  query?: HttpTypes.AdminProductListParams,
  options?: Omit<
    UseQueryOptions<
      { products: any[]; count: number },
      FetchError,
      { products: any[]; count: number },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.client.fetch<{ products: any[]; count: number }>(
        `/partners/stores/${storeId}/products`,
        { method: "GET" }
      ),
    queryKey: productsQueryKeys.list(query),
    enabled: !!storeId && (options?.enabled !== false),
    ...options,
  })

  return { ...data, ...rest }
}

export const useCreateProduct = (
  options?: UseMutationOptions<
    { product: any },
    FetchError,
    HttpTypes.AdminCreateProduct
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ product: any }>(
        `/partners/stores/${storeId}/products`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export type QuickCreateProductPayload = {
  title: string
  description?: string
  thumbnail?: string
  images?: string[]
  price: number
  stock_quantity?: number
}

export const useCreateQuickProduct = (
  options?: UseMutationOptions<
    { product: any },
    FetchError,
    QuickCreateProductPayload
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ product: any }>(
        `/partners/stores/${storeId}/products/quick`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useUpdateProduct = (
  id: string,
  options?: UseMutationOptions<
    { product: any },
    FetchError,
    HttpTypes.AdminUpdateProduct
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ product: any }>(
        `/partners/stores/${storeId}/products/${id}`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      })
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(id),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useDeleteProduct = (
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
    mutationFn: () =>
      sdk.client.fetch<{ id: string; object: string; deleted: boolean }>(
        `/partners/stores/${storeId}/products/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: (data: any, variables: any, onMutateResult: any, context: any) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.detail(id) })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useExportProducts = (
  _query?: HttpTypes.AdminProductListParams,
  options?: UseMutationOptions<
    HttpTypes.AdminExportProductResponse,
    FetchError,
    HttpTypes.AdminExportProductRequest
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminExportProductResponse>(
        `/partners/stores/${storeId}/products/export`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useImportProducts = (
  options?: UseMutationOptions<
    HttpTypes.AdminImportProductResponse,
    FetchError,
    HttpTypes.AdminImportProductRequest
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminImportProductResponse>(
        `/partners/stores/${storeId}/products/import`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useConfirmImportProducts = (
  options?: UseMutationOptions<{}, FetchError, string>
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{}>(
        `/partners/stores/${storeId}/products/import/${payload}/confirm`,
        { method: "POST" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useBatchImageVariants = (
  productId: string,
  imageId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminBatchImageVariantResponse,
    FetchError,
    HttpTypes.AdminBatchImageVariantRequest
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminBatchImageVariantResponse>(
        `/partners/stores/${storeId}/products/${productId}/images/${imageId}/variants/batch`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.details() })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

export const useBatchVariantImages = (
  productId: string,
  variantId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminBatchVariantImagesResponse,
    FetchError,
    HttpTypes.AdminBatchVariantImagesRequest
  >
) => {
  const { stores } = usePartnerStores()
  const storeId = stores?.[0]?.id

  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<HttpTypes.AdminBatchVariantImagesResponse>(
        `/partners/stores/${storeId}/products/${productId}/variants/${variantId}/images/batch`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.list({ productId }),
      })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variantId),
      })

      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

// #859 S3 (#862): read the artisan made-to-order / maker-story detail for one
// of the partner's own products.
export const useArtisanProductDetail = (
  productId: string,
  options?: Omit<
    UseQueryOptions<
      { artisan_detail: ArtisanProductDetail },
      FetchError,
      { artisan_detail: ArtisanProductDetail },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: artisanDetailQueryKeys.detail(productId),
    queryFn: () =>
      sdk.client.fetch<{ artisan_detail: ArtisanProductDetail }>(
        `/partners/products/${productId}/artisan-detail`,
        { method: "GET" }
      ),
    ...options,
  })

  return { ...data, ...rest }
}

// #859: a private, shareable review link for one of the partner's own products.
// The product lists on the core storefront under a token-gated, non-discoverable
// `/products/preview/:token` route — safe to share before/around publishing.
export type ProductPreviewLink = {
  token: string
  path: string
  url: string
  status: string
}

export const useProductPreviewLink = (
  productId: string,
  options?: UseMutationOptions<ProductPreviewLink, FetchError, void>
) => {
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<ProductPreviewLink>(
        `/partners/products/${productId}/preview-link`,
        { method: "GET" }
      ),
    ...options,
  })
}

// #859 S3 (#862): upsert the artisan made-to-order / maker-story detail.
export const useUpsertArtisanProductDetail = (
  productId: string,
  options?: UseMutationOptions<
    { artisan_detail: ArtisanProductDetail },
    FetchError,
    NonNullable<ArtisanProductDetail>
  >
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ artisan_detail: ArtisanProductDetail }>(
        `/partners/products/${productId}/artisan-detail`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: artisanDetailQueryKeys.detail(productId),
      })
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

// ── Product spec (#1342) ─────────────────────────────────────────────────────
//
// The partner-authored production spec: the weave, its measured parameters, the
// colour palette the product can be made in, and any spec the catalog does not
// cover. Written before a custom order is taken, which is why it lives in its
// own linked module rather than in product metadata — a product save would
// overwrite that blob wholesale.

const PRODUCT_SPEC_QUERY_KEY = "product_spec" as const
export const productSpecQueryKeys = queryKeysFactory(PRODUCT_SPEC_QUERY_KEY)

const WEAVE_CATALOG_QUERY_KEY = "weave_catalog" as const
export const weaveCatalogQueryKeys = queryKeysFactory(WEAVE_CATALOG_QUERY_KEY)

/** Mirrors `WeaveParamDef` in the backend catalog — min/max/step drive the input. */
export type WeaveParamDef = {
  key: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  default: number
}

export type WeavePreset = {
  value: string
  label: string
  detailLabel: string
  params?: Record<string, number>
  finishes?: string[]
  note?: string
}

export type WeaveTechnique = {
  slug: string
  label: string
  family: string
  description: string
  params: WeaveParamDef[]
  defaultFinishes: string[]
  presets: WeavePreset[]
}

export type ProductSpecColor = {
  id?: string
  name: string
  hex_code?: string | null
  usage_notes?: string | null
  order?: number
  available?: boolean
}

export type ProductSpecField = {
  id?: string
  key: string
  label?: string | null
  value?: string | null
  order?: number
}

export type ProductSpecOptionValue = {
  id?: string
  label: string
  note?: string | null
  order?: number
  available?: boolean
}

/**
 * A choice the CUSTOMER makes, as against `ProductSpecField` which is a fact the
 * partner states. The partner names the axis, so "Embroidery", "Border" and
 * "Color Pattern" are all this one shape.
 */
export type ProductSpecOption = {
  id?: string
  key: string
  label?: string | null
  help_text?: string | null
  required?: boolean
  order?: number
  values: ProductSpecOptionValue[]
}

export type ProductSpec = {
  id?: string
  product_id?: string
  weave_technique?: string | null
  weave_label?: string | null
  params?: Record<string, number> | null
  /**
   * The FINISHED piece, in centimetres. NOT a weave param — those are keyed to
   * the chosen technique and rejected without one; a size belongs to the
   * article and survives a product that has no weave at all.
   */
  finished_length_cm?: number | null
  finished_width_cm?: number | null
  /** What the trade calls that size — "Stole", "Full shawl". */
  size_label?: string | null
  finishes?: string[] | null
  notes?: string | null
  accepting_custom_orders?: boolean | null
  custom_order_lead_time_days?: number | null
  colors?: ProductSpecColor[]
  fields?: ProductSpecField[]
  options?: ProductSpecOption[]
} | null

/**
 * The payload the upsert route accepts. `colors`/`fields`/`options` REPLACE
 * what is stored when sent, so omitting a key and sending `[]` differ.
 */
export type ProductSpecPayload = Omit<
  NonNullable<ProductSpec>,
  "id" | "product_id"
>

/**
 * The weaving-technique catalog behind the picker.
 *
 * Static for the life of a deploy — the ranges, defaults and presets come from
 * the same module the backend validates against — so it is cached hard rather
 * than refetched per product.
 */
export const useWeaveCatalog = (
  options?: Omit<
    UseQueryOptions<
      { families: string[]; techniques: WeaveTechnique[] },
      FetchError,
      { families: string[]; techniques: WeaveTechnique[] },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: weaveCatalogQueryKeys.lists(),
    queryFn: () =>
      sdk.client.fetch<{ families: string[]; techniques: WeaveTechnique[] }>(
        "/partners/products/spec-catalog",
        { method: "GET" }
      ),
    staleTime: Infinity,
    ...options,
  })

  return { ...data, ...rest }
}

/** Read one of the partner's own products' spec (`spec` is null if unwritten). */
export const useProductSpec = (
  productId: string,
  options?: Omit<
    UseQueryOptions<
      { spec: ProductSpec },
      FetchError,
      { spec: ProductSpec },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: productSpecQueryKeys.detail(productId),
    queryFn: () =>
      sdk.client.fetch<{ spec: ProductSpec }>(
        `/partners/products/${productId}/spec`,
        { method: "GET" }
      ),
    ...options,
  })

  return { ...data, ...rest }
}

/** Create or update the spec. Omitting `colors`/`fields` leaves them alone. */
export const useUpsertProductSpec = (
  productId: string,
  options?: UseMutationOptions<
    { spec: ProductSpec },
    FetchError,
    ProductSpecPayload
  >
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ spec: ProductSpec }>(
        `/partners/products/${productId}/spec`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: productSpecQueryKeys.detail(productId),
      })
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

/**
 * Upsert a spec for a product whose id is only known at call time.
 *
 * The create wizard needs this: the spec is authored BEFORE the product
 * exists, so there is no id to close over when the hook is called — the
 * product is created first, and its id arrives with the mutation variables.
 */
export const useUpsertProductSpecFor = (
  options?: UseMutationOptions<
    { spec: ProductSpec },
    FetchError,
    { product_id: string; payload: ProductSpecPayload }
  >
) => {
  return useMutation({
    mutationFn: ({ product_id, payload }) =>
      sdk.client.fetch<{ spec: ProductSpec }>(
        `/partners/products/${product_id}/spec`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: productSpecQueryKeys.detail(variables.product_id),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}

const OPTION_PALETTES_QUERY_KEY = "option_palettes" as const
export const optionPalettesQueryKeys = queryKeysFactory(
  OPTION_PALETTES_QUERY_KEY
)

export type PaletteValue = {
  id: string
  value: string
  hex: string | null
  custom: boolean
}

export type OptionPalette = {
  id: string
  title: string
  values: PaletteValue[]
}

/**
 * The curated option vocabularies — Colour and its palette today.
 *
 * The backend returns the shared values plus THIS partner's own additions and
 * nobody else's, so the list can be rendered as-is. Values carry their hex, so
 * a swatch needs no second request.
 */
export const useOptionPalettes = (
  options?: Omit<
    UseQueryOptions<
      { palettes: OptionPalette[] },
      FetchError,
      { palettes: OptionPalette[] },
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: optionPalettesQueryKeys.lists(),
    queryFn: () =>
      sdk.client.fetch<{ palettes: OptionPalette[] }>(
        "/partners/option-palettes",
        { method: "GET" }
      ),
    staleTime: 5 * 60 * 1000,
    ...options,
  })

  return { ...data, ...rest }
}

/**
 * The palette for a given option title, or null when the partner is authoring
 * an option of their own (Material, Spin Type) and should get a free-text list.
 */
export const usePaletteForTitle = (title?: string) => {
  const { palettes, isPending } = useOptionPalettes()
  const normalized = (title ?? "").trim().toLowerCase()
  const palette =
    (palettes ?? []).find((p) => p.title.trim().toLowerCase() === normalized) ??
    null
  return { palette, isPending }
}
