/** LOCAL ONLY — puts the local test sample back on the maker's GOODS profile (as on production before #3004), then runs the job dry and for real. */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { moveDropshipSamplesToLetterPostJob } from "../api/admin/ops/maintenance-jobs/move-dropship-samples-to-letter-post-job"
import { disableDropship, enableDropship, pickDropshipProfile, readDropshipState } from "../lib/dropship"

const PRODUCT = "prod_01M8XV1MQJWDBS4TMB0Y7XFGH9"

export default async function localCheckDropshipSampleJob({ container }: { container: any }) {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "")) throw new Error("local only")
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const read = async () =>
    (await query.graph({ entity: "product", fields: ["id", "metadata", "shipping_profile.id", "shipping_profile.name"], filters: { id: PRODUCT } })).data[0]
  const p = await read()
  const state = readDropshipState(p.metadata)!
  const goods = pickDropshipProfile(await fulfillment.listShippingProfiles({ type: "dropship" }), state.supplier_partner_id)
  await updateProductsWorkflow(container).run({
    input: {
      selector: { id: PRODUCT },
      update: { shipping_profile_id: goods.id, metadata: { ...p.metadata, dropship: { ...state, shipping_profile_id: goods.id } } },
    } as any,
  })
  const before = await read()
  const dry = await moveDropshipSamplesToLetterPostJob.run(container, { dry_run: true, params: {} })
  const afterDry = await read()
  const real = await moveDropshipSamplesToLetterPostJob.run(container, { dry_run: false, params: { product_id: PRODUCT } })
  const after = await read()
  const again = await moveDropshipSamplesToLetterPostJob.run(container, { dry_run: false, params: {} })
  // Switch-off rule: another product of this store still ships from the maker
  // (prod_…F90V1 on the goods profile), so the maker's point must stay linked.
  const linked = async () =>
    (
      await query.graph({ entity: "sales_channel", fields: ["id", "stock_locations.id"], filters: { id: "sc_01M8TJGAJ6R1FV230HY3TGK84K" } })
    ).data[0].stock_locations.some((l: any) => l.id === state.location_id)
  const other = (await query.graph({ entity: "product", fields: ["id", "metadata", "sales_channels.id"], filters: { id: "prod_01M8XV7QK5NV2NTX23MTAF90V1" } })).data[0]
  const linkedBefore = await linked()
  await disableDropship({ container, producer_partner_id: "01M8TJC355JD7NMKZRJG54KBMS", product_id: PRODUCT })
  const linkedAfterOff = await linked()
  await enableDropship({ container, producer_partner_id: "01M8TJC355JD7NMKZRJG54KBMS", product_id: PRODUCT, supplier_partner_id: state.supplier_partner_id })
  console.log(
    "RESULT2 " +
      JSON.stringify({
        other_product_dropship_on: !!readDropshipState(other.metadata),
        other_product_channels: (other.sales_channels || []).map((c: any) => c.id),
        linkedBefore,
        linkedAfterOff,
      })
  )
  console.log(
    "RESULT " +
      JSON.stringify(
        {
          before: before.shipping_profile.name,
          dry: { summary: dry.summary, changes: dry.changes },
          after_dry_unchanged: afterDry.shipping_profile.id === before.shipping_profile.id,
          real: { summary: real.summary, changes: real.changes },
          after: after.shipping_profile.name,
          pay_kept: JSON.stringify(readDropshipState(after.metadata)?.supplier_pay),
          enabled_at_kept: readDropshipState(after.metadata)?.enabled_at === state.enabled_at,
          previous_kept: readDropshipState(after.metadata)?.previous_shipping_profile_id === state.previous_shipping_profile_id,
          again: again.summary,
        },
        null,
        1
      )
  )
}
