/**
 * The producer picks the fabric of a sample from the ones they listed, and may
 * pick again until they pay (founder, 2026-12-31).
 *
 * An accepted, unpaid price is taken back first: its total was for the other
 * fabric, so the producer sees the new one and accepts again. Fabric set aside
 * for the earlier pick is let go. Stopping half way leaves the earlier pick
 * standing with nothing accepted, and picking again finishes it.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import DesignInventoryLink from "../links/design-inventory-link"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { pickedFabric, picksOne } from "../modules/design_inquiry/lib/fabric-options"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { billHasAnyPayment } from "../modules/inventory_orders/lib/purchase-bill"
import { updateDesignInventoryLinkWorkflow } from "../workflows/designs/inventory/link-inventory"
import { withdrawEstimateAcceptanceWorkflow } from "../workflows/design-inquiries/withdraw-estimate-acceptance"
import { withdrawMaterialLine } from "./jyt-materials"
import { readRequestFabric } from "./request-fabric"
import { estimateRequestLockKey } from "./sample-stage"

const refuse = (why: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, why)

export async function pickSampleFabric(
  container: any,
  input: { producer_partner_id: string; design_id: string; inquiry_id: string; inventory_item_id: string }
): Promise<{ accept_again: boolean }> {
  return container.resolve(Modules.LOCKING).execute([estimateRequestLockKey(input.inquiry_id)], () => pick(container, input), { timeout: 15 })
}

async function pick(container: any, input: Parameters<typeof pickSampleFabric>[1]) {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry] = await service.listDesignInquiries(
    { id: input.inquiry_id, design_id: input.design_id, kind: "estimate", requested_by_partner_id: input.producer_partner_id },
    { relations: ["responses"], take: 1 }
  )
  if (!inquiry) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
  if (!picksOne(inquiry)) throw refuse("There is no fabric to pick on this request")
  if (inquiry.cancelled_at) throw refuse("You took that request back")
  const wanted = (inquiry.facets?.materials ?? []).find((m: any) => m.inventory_item_id === input.inventory_item_id)
  if (!wanted) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That fabric is not one of the choices on this request")

  const accepted = (inquiry.responses ?? []).find((r: any) => r.accepted_at)
  // Taken in the maker's own fabric: whatever was picked before is not what the sample is made in now.
  const inTheirs = accepted ? await inMakersOwn(container, accepted.id) : false
  const same = !inTheirs && inquiry.picked_fabric_id === input.inventory_item_id
  if (same && accepted) return { accept_again: false }
  if (!same) await letGoOfEarlierPick(container, inquiry, accepted, input)

  const supply = (
    await readRequestFabric(container, {
      producer_partner_id: input.producer_partner_id,
      design_id: input.design_id,
      asks: [{ id: inquiry.id, materials: [wanted], pieces: Number(inquiry.facets?.quantity) }],
    })
  ).get(inquiry.id)?.[0]
  const state = supply?.asked.state
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // The accept locks this row too: whichever is second sees what the first did.
  await pg.transaction(async (trx: any) => {
    await trx.raw(`select id from design_inquiry where id = ? for update`, [inquiry.id])
    const won = await trx.raw(
      `update design_inquiry set picked_fabric_id = ?, picked_fabric_at = now(), picked_fabric_in_stock = ?, updated_at = now()
        where id = ? and cancelled_at is null and deleted_at is null
          and not exists (select 1 from design_inquiry_response r
                           where r.inquiry_id = design_inquiry.id and r.accepted_at is not null and r.deleted_at is null)
        returning id`,
      [input.inventory_item_id, state === "in_stock" ? true : state === "woven_to_order" ? false : null, inquiry.id]
    )
    if (!(won?.rows ?? []).length) throw refuse("This request was just changed. Reload and pick again.")
  })
  await planWithPicked(container, inquiry, input.inventory_item_id)
  return { accept_again: !same && !!accepted }
}

const inMakersOwn = async (container: any, responseId: string): Promise<boolean> => {
  const [job] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs(
    { design_inquiry_response_id: responseId, status: ["awaiting_payment", "sent"] },
    { take: 1 }
  )
  return !!job?.own_fabric
}

/** The design's plan counts what was picked, so what one piece and the full order cost follow it. Picking again repeats this. */
async function planWithPicked(container: any, inquiry: any, pickedId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const options = (inquiry.facets?.materials ?? []).map((m: any) => m.inventory_item_id)
  const { data } = await query.graph({
    entity: DesignInventoryLink.entryPoint,
    fields: ["inventory_item_id", "in_piece"],
    filters: { design_id: inquiry.design_id, inventory_item_id: options },
  })
  for (const link of data ?? []) {
    const in_piece = link.inventory_item_id === pickedId
    if ((link.in_piece ?? null) === in_piece) continue
    await updateDesignInventoryLinkWorkflow(container).run({
      input: { design_id: inquiry.design_id, inventory_id: link.inventory_item_id, in_piece },
    })
  }
}

/** Nothing here once anything is paid: the pick then stands. */
async function letGoOfEarlierPick(container: any, inquiry: any, accepted: any, input: Parameters<typeof pickSampleFabric>[1]) {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const was = pickedFabric(inquiry)?.name ?? "the fabric"
  const paid = () => refuse(`You have paid for this sample in ${was}, so the fabric can no longer change`)
  const lines: any[] = (inquiry.responses ?? []).length
    ? await bills.listPurchaseBillMaterials(
        { for_sample_response_id: inquiry.responses.map((r: any) => r.id), status: ["awaiting_payment", "active"] },
        { relations: ["bill", "bill.payments"], take: null }
      )
    : []
  if (lines.some((l) => billHasAnyPayment(l.bill?.payments ?? []))) throw paid()
  if (accepted) {
    const [job] = await bills.listPurchaseBillJobs(
      { design_inquiry_response_id: accepted.id, status: ["awaiting_payment", "sent"] },
      { relations: ["bill", "bill.payments"], take: 1 }
    )
    if (!job || job.status !== "awaiting_payment" || billHasAnyPayment(job.bill?.payments ?? [])) throw paid()
    await withdrawEstimateAcceptanceWorkflow(container).run({
      input: { producer_partner_id: input.producer_partner_id, design_id: input.design_id, inquiry_id: inquiry.id },
    })
  }
  for (const line of lines) {
    await withdrawMaterialLine(container, { line_id: line.id, by: input.producer_partner_id, reason: "Another fabric was picked for the sample" })
  }
}
