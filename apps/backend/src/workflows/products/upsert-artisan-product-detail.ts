import {
  createWorkflow,
  createStep,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ARTISAN_PRODUCT_DETAIL_MODULE } from "../../modules/artisan-product-detail"
import productArtisanDetailLink from "../../links/product-artisan-detail"

export type ArtisanProductDetailInput = {
  made_to_order?: boolean
  lead_time_days?: number | null
  lead_time_label?: string | null
  min_order_quantity?: number | null
  maker_story?: string | null
  production_photos?: string[] | null
}

export type UpsertArtisanProductDetailInput = {
  product_id: string
  data: ArtisanProductDetailInput
}

/**
 * Upsert the artisan detail row for a product and ensure the product ↔ detail
 * module link exists (issue #859 S3 / #862). Idempotent: re-running updates the
 * existing row rather than creating a duplicate (product_id is unique).
 */
type UpsertCompensation = {
  created: boolean
  id: string
  product_id?: string
  prev?: ArtisanProductDetailInput
}

/**
 * Make the product's one artisan-detail link point at `detailId`. Exported for
 * the unit test: the second-save case is the one that broke.
 */
export async function ensureProductDetailLink(
  link: any,
  query: any,
  productId: string,
  detailId: string
): Promise<void> {
  const { data } = await query.graph({
    entity: productArtisanDetailLink.entryPoint,
    fields: ["product_id", "artisan_product_detail_id"],
    filters: { product_id: productId },
  })
  const existing: any[] = data || []
  if (existing.some((l) => l?.artisan_product_detail_id === detailId)) return
  for (const stale of existing) {
    await link.dismiss({
      [Modules.PRODUCT]: { product_id: productId },
      [ARTISAN_PRODUCT_DETAIL_MODULE]: { artisan_product_detail_id: stale.artisan_product_detail_id },
    })
  }
  await link.create({
    [Modules.PRODUCT]: { product_id: productId },
    [ARTISAN_PRODUCT_DETAIL_MODULE]: { artisan_product_detail_id: detailId },
  })
}

const upsertArtisanProductDetailStep = createStep(
  "upsert-artisan-product-detail",
  async (input: UpsertArtisanProductDetailInput, { container }) => {
    const service: any = container.resolve(ARTISAN_PRODUCT_DETAIL_MODULE)
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)

    const existing = await service.findByProduct(input.product_id)

    let detail: any
    let compensation: UpsertCompensation
    if (existing) {
      detail = await service.updateArtisanProductDetails({
        id: existing.id,
        ...input.data,
      })
      // Return the prior values so a failed downstream step can restore them.
      compensation = {
        created: false,
        id: existing.id,
        prev: {
          made_to_order: existing.made_to_order,
          lead_time_days: existing.lead_time_days,
          lead_time_label: existing.lead_time_label,
          min_order_quantity: existing.min_order_quantity,
          maker_story: existing.maker_story,
          production_photos: existing.production_photos ?? null,
        },
      }
    } else {
      detail = await service.createArtisanProductDetails({
        product_id: input.product_id,
        ...input.data,
      })
      compensation = {
        created: true,
        id: detail.id,
        product_id: input.product_id,
      }
    }

    // Ensure the product ↔ detail link on BOTH paths, so a row whose link never
    // persisted (link-migration lag on first write) heals on the next save and
    // the storefront sees the maker story again (#859).
    //
    // 🔴 `link.create` is NOT idempotent here: the link is one-to-one, and
    // Medusa refuses ANY second link for a product — even the identical pair —
    // with "Cannot create multiple links between 'product' and
    // 'artisanProductDetail'". That broke every save after the first (#2732).
    // So: read the product's link first; keep it if it already points at this
    // row, replace it if it points at a stale one, create it if absent.
    await ensureProductDetailLink(
      link,
      container.resolve(ContainerRegistrationKeys.QUERY),
      input.product_id,
      detail.id
    )

    return new StepResponse(detail, compensation)
  },
  async (compensation: UpsertCompensation | undefined, { container }) => {
    if (!compensation) return
    const service: any = container.resolve(ARTISAN_PRODUCT_DETAIL_MODULE)
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)

    if (compensation.created) {
      await link
        .dismiss({
          [Modules.PRODUCT]: { product_id: compensation.product_id },
          [ARTISAN_PRODUCT_DETAIL_MODULE]: {
            artisan_product_detail_id: compensation.id,
          },
        })
        .catch(() => {})
      await service.deleteArtisanProductDetails(compensation.id)
      return
    }

    await service.updateArtisanProductDetails({
      id: compensation.id,
      ...compensation.prev,
    })
  }
)

export const upsertArtisanProductDetailWorkflow = createWorkflow(
  "upsert-artisan-product-detail",
  (input: UpsertArtisanProductDetailInput) => {
    const detail = upsertArtisanProductDetailStep(input)
    return new WorkflowResponse(detail)
  }
)
