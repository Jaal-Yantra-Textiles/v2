import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { DROPSHIP_PROFILE_TYPE, enableDropship, productsOnProfiles, readDropshipState } from "../../../../lib/dropship"
import { isSampleProductType } from "../../../../lib/sample-next-steps"

import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * #3004 — samples that a maker ships for a seller, switched on BEFORE samples
 * had their own profile, sit on the maker's goods profile: courier in the
 * maker's country only, so nobody abroad can order them (order #5027, a swatch
 * set to Slovenia, was placed by hand on 2026-12-22).
 *
 * This re-saves each such product through the same code the seller's "ships
 * from the maker" switch runs: the product moves onto the maker's samples
 * profile, and the seller's own flat post option is copied onto the maker's
 * point. The maker, the maker's pay and the date it was switched on are kept.
 * It messages nobody. Running it twice changes nothing the second time.
 */

const paramsSchema = z.object({ product_id: z.string().min(1).optional() })

export type DropshipSampleRow = {
  product_id: string
  title: string
  supplier_partner_id: string
  supplier_name: string
  profile_id: string
  channel_ids: string[]
}

/**
 * PURE — sample products still on a maker's GOODS drop-ship profile.
 * `products` carry `shipping_profile_id` (see `productsOnProfiles`).
 */
export function samplesOnGoodsProfile(profiles: any[], products: any[], onlyProductId?: string): DropshipSampleRow[] {
  const goods = new Set(
    (profiles || [])
      .filter((sp) => sp?.type === DROPSHIP_PROFILE_TYPE && (sp?.metadata as any)?.samples !== true)
      .map((sp) => sp.id)
  )
  const rows: DropshipSampleRow[] = []
  for (const p of products || []) {
    if (!goods.has(p?.shipping_profile_id)) continue
    if (onlyProductId && p?.id !== onlyProductId) continue
    const state = readDropshipState(p?.metadata)
    if (!state || !isSampleProductType(p?.type?.value)) continue
    rows.push({
      product_id: p.id,
      title: p.title ?? p.id,
      supplier_partner_id: state.supplier_partner_id,
      supplier_name: state.supplier_name,
      profile_id: p.shipping_profile_id,
      channel_ids: (p.sales_channels || []).map((c: any) => c?.id).filter(Boolean),
    })
  }
  return rows.sort((a, b) => a.product_id.localeCompare(b.product_id))
}

export const moveDropshipSamplesToLetterPostJob: MaintenanceJob = {
  id: "move-dropship-samples-to-letter-post",
  label: "Give maker-shipped samples a letter-post option for buyers abroad (#3004)",
  description:
    "Sample products (type Sample / Swatch) that a maker ships for a seller and that still sit on the maker's goods profile can only be bought in the maker's country. This moves each onto the maker's samples profile and copies the seller's own flat post option (name, prices, countries) onto the maker's shipping point. Maker, maker's pay and switch-on date are kept; nobody is messaged. Optional product_id limits it to one product. Dry-run lists the products.",
  params: [
    {
      name: "product_id",
      type: "string",
      required: false,
      description: "Only this product, e.g. 'prod_...'. Omit for every maker-shipped sample.",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params ?? {})
    if (!parsed.success) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
    }
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const fulfillment: any = container.resolve(Modules.FULFILLMENT)
    const profiles = await fulfillment.listShippingProfiles({ type: DROPSHIP_PROFILE_TYPE })
    const products = await productsOnProfiles(
      container,
      (profiles || []).map((sp: any) => sp.id),
      ["id", "title", "metadata", "type.value", "sales_channels.id"]
    )
    const rows = samplesOnGoodsProfile(profiles || [], products, parsed.data.product_id)
    const job_id = "move-dropship-samples-to-letter-post"
    if (!rows.length) {
      return { job_id, dry_run, applied: false, summary: "No maker-shipped sample is on a goods profile.", changes: [] }
    }

    // Seller = the partner whose store channel lists the product.
    const { data: partners } = await query.graph({
      entity: "partners",
      fields: ["id", "name", "stores.default_sales_channel_id"],
      pagination: { take: 5000 },
    })
    const sellerOf = (row: DropshipSampleRow) =>
      (partners || []).find(
        (p: any) =>
          p?.id !== row.supplier_partner_id &&
          (p?.stores || []).some((s: any) => row.channel_ids.includes(s?.default_sales_channel_id))
      ) ?? null

    const changes: MaintenanceChange[] = []
    const problems: string[] = []
    for (const row of rows) {
      const seller = sellerOf(row)
      if (!seller) {
        problems.push(`${row.product_id} (${row.title}): no seller store lists it`)
        continue
      }
      const before = `goods profile ${row.profile_id} (ships from ${row.supplier_name})`
      if (dry_run) {
        changes.push({
          entity: "product",
          id: row.product_id,
          field: "shipping_profile",
          before,
          after: `${row.supplier_name}'s samples profile, with ${seller.name}'s post option copied to the maker's point`,
        })
        continue
      }
      try {
        const out = await enableDropship({
          container,
          producer_partner_id: seller.id,
          product_id: row.product_id,
          supplier_partner_id: row.supplier_partner_id,
        })
        const post = out.sample_post
        changes.push({
          entity: "product",
          id: row.product_id,
          field: "shipping_profile",
          before,
          after:
            `samples profile ${out.dropship.shipping_profile_id}; post option ` +
            (post?.status === "added"
              ? `"${post.option_name}" added for ${post.countries} countries`
              : post?.status === "existing"
                ? `"${post.option_name}" already there`
                : `NOT added: ${post?.reason ?? "unknown"}`),
        })
      } catch (e: any) {
        problems.push(`${row.product_id} (${row.title}): ${String(e?.message ?? e)}`)
      }
    }
    const tail = problems.length ? ` Skipped ${problems.length}: ${problems.join(" | ")}` : ""
    return {
      job_id,
      dry_run,
      applied: !dry_run && changes.length > 0,
      summary: `${dry_run ? "Would move" : "Moved"} ${changes.length} maker-shipped sample(s) onto the samples profile.${tail}`,
      changes,
    }
  },
}
