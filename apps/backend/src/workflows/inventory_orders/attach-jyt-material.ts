import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"

import {
  addLineToDesign,
  claimMaterialLine,
  createLineReservation,
  ensureLineTransfer,
  onAccountOutstanding,
  resolveJytOffer,
  resolveMakerWarehouse,
  restoreDesignLink,
} from "../../lib/jyt-materials"
import { sampleMetres } from "../../lib/sample-price"
import { producerPaysCourier } from "../../lib/courier-terms"
import { undoMetresStated } from "../../lib/jyt-material-metres"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../lib/partner-plan-features"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { whyNotAcceptable } from "../../modules/design_inquiry/lib/estimate"
import { NO_FABRIC_PICKED, pickedFabric } from "../../modules/design_inquiry/lib/fabric-options"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { ruleOnRequest } from "../../modules/inventory_orders/lib/sample-price"
import {
  JYT_MATERIAL_CURRENCY,
  NOT_INR_MESSAGE,
  claimRefusal,
  jytMaterialConfig,
  minimumRefusal,
  onAccountRefusal,
  priceJytMaterial,
  producerCurrency,
  q6,
  unitCostFor,
} from "../../modules/inventory_orders/lib/jyt-material"
import { PARTNER_MODULE } from "../../modules/partner"
import { openPurchaseBillPaymentStep } from "./purchase-bill"

/**
 * #2990 — a producer attaches JYT's own material to their design.
 *
 * One call makes three things that must agree: the design's material line, a
 * hold on the stock so nobody else can take it, and a line on the producer's
 * bill (cost, fee, GST apart; price frozen now).
 *
 * An ordinary producer pays first: the line waits at `awaiting_payment`, the
 * hold lapses after 7 days, and the maker's job is not sent until it is paid.
 * A trusted partner (staff set the switch and a limit) gets it at once, "on
 * account" — the bill line is still made; it is never free.
 */

export type AttachJytMaterialInput = {
  producer_partner_id: string
  design_id: string
  inventory_item_id: string
  quantity: number
  /** What ONE piece needs, in the same unit. Saved on the design; `quantity` is the total taken. */
  per_piece_quantity?: number | null
  location_id?: string | null
  earmark_id?: string | null
  maker_partner_id?: string | null
  /** Omit to use the account's default: on account for a trusted partner, else pay first. */
  terms?: "prepaid" | "on_account"
  /** The maker's sample price this fabric is for: cloth already at that maker then has no minimum. */
  sample_response_id?: string | null
  /** The producer was shown that they pay the whole freight. */
  freight_terms_shown?: boolean
}

type AttachPlan = {
  producer_partner_id: string
  design_id: string
  inventory_item_id: string
  raw_material_id: string | null
  title: string
  unit: string | null
  source: "jyt_location" | "earmark"
  earmark_id: string | null
  location_id: string
  maker_partner_id: string | null
  quantity: number
  per_piece_quantity: number | null
  unit_cost: number
  list_unit_cost: number | null
  pack_size: number | null
  pack_discount_percent: number | null
  pack_discount_from_supplier: boolean | null
  fee_bps: number
  gst_bps: number
  cost_amount: number
  fee_amount: number
  gst_amount: number
  amount: number
  terms: "prepaid" | "on_account"
  freight_producer_share: number | null
  expires_at: string | null
  for_sample_response_id: string | null
}

/** The maker who gave this sample price, if it is a live one for this design under the sample rule. With a choice of fabrics, only the picked one is taken for it. */
async function sampleMaker(container: any, input: AttachJytMaterialInput): Promise<{ maker_id: string; can_pick_another: boolean; still_needs: number } | null> {
  if (!input.sample_response_id) return null
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [response] = await service.listDesignInquiryResponses({ id: input.sample_response_id }, { relations: ["inquiry"], take: 1 })
  const inquiry = response?.inquiry
  if (
    !inquiry ||
    inquiry.design_id !== input.design_id ||
    inquiry.requested_by_partner_id !== input.producer_partner_id ||
    inquiry.cancelled_at ||
    !ruleOnRequest(inquiry)
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "There is no such sample price for this design")
  }
  const why = response.accepted_at ? null : whyNotAcceptable(response, [response], new Date())
  if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
  if (inquiry.pick_one_fabric) {
    const picked = pickedFabric(inquiry)
    if (!picked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NO_FABRIC_PICKED)
    if (picked.inventory_item_id !== input.inventory_item_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `You picked ${picked.name} for this sample. Pick this fabric first to take it instead.`)
    }
  }
  const answers: any[] = await service.listDesignInquiryResponses({ inquiry_id: inquiry.id }, { take: null })
  const taken: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
    { for_sample_response_id: answers.map((r) => r.id), inventory_item_id: input.inventory_item_id, status: ["awaiting_payment", "active"] },
    { take: null }
  )
  const has = taken.filter((l) => !l.replaces_line_id).reduce((sum, l) => sum + Number(l.quantity), 0)
  return {
    maker_id: response.partner_id,
    can_pick_another: !!inquiry.pick_one_fabric,
    still_needs: q6(Math.max(0, (sampleMetres(inquiry, input.inventory_item_id) ?? 0) - has)),
  }
}

const validateAttachStep = createStep(
  "validate-attach-jyt-material",
  async (input: AttachJytMaterialInput, { container }) => {
    if (!(await partnerHasPlanFeature(container as any, input.producer_partner_id, PLAN_FEATURE_PRODUCER))) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Buying materials from JYT is part of the producer plan.")
    }
    const partners: any = container.resolve(PARTNER_MODULE)
    const partner = await partners.retrievePartner(input.producer_partner_id, {
      select: ["id", "currency_code", "country_code", "materials_on_account", "materials_on_account_limit", "materials_on_account_unlimited"],
    })
    // v1: India and INR only.
    if (producerCurrency(partner) !== JYT_MATERIAL_CURRENCY) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_INR_MESSAGE)
    }

    const quantity = q6(Number(input.quantity))
    const sample = await sampleMaker(container, input)
    const another = sample?.can_pick_another ? " Or pick another fabric for this sample." : ""
    const offer = await resolveJytOffer(container, input).catch((e: any) => {
      if (!another || e?.type !== MedusaError.Types.NOT_FOUND) throw e
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This fabric has run out.${another}`)
    })
    const forMaker = sample?.maker_id ?? null
    const noMinimum = !!forMaker && offer.source === "earmark" && offer.holder_partner_id === forMaker
    const runOut = claimRefusal({ available: offer.available_quantity, wanted: quantity, unit: offer.unit })
    const short =
      (runOut && runOut + another) ??
      (noMinimum ? null : minimumRefusal({ unit: offer.unit, available: offer.available_quantity, wanted: quantity }))
    if (short) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, short)
    if (sample && quantity < sample.still_needs) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `This sample needs ${sample.still_needs} ${String(offer.unit ?? "").toLowerCase()} of this fabric. Take at least that much.`.replace("  ", " ")
      )
    }

    // Where it goes. Fabric already at a maker's warehouse is for that maker.
    let makerId = input.maker_partner_id ?? null
    if (offer.source === "earmark") {
      const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
      const earmark = await svc.retrieveMaterialEarmark(offer.earmark_id)
      // Fabric held at one maker's warehouse is used by THAT maker. Sending it
      // on to another maker moves real cloth: JYT proposes that transfer, it
      // never happens by itself (founder rule 11).
      if (makerId && earmark.holder_partner_id && makerId !== earmark.holder_partner_id) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "This fabric is already at another maker's warehouse. Choose that maker, or ask JYT to move the fabric to the new maker first."
        )
      }
      makerId = makerId ?? earmark.holder_partner_id ?? null
    }
    if (makerId) await resolveMakerWarehouse(container, makerId)

    const cfg = jytMaterialConfig()
    // Whole packs at the pack price. Worked out here from the stock and the metres, never sent in.
    const { unit_cost, packs } = unitCostFor({ unit_cost: offer.unit_cost, quantity, pack: offer.pack, available: offer.available_quantity })
    const price = priceJytMaterial({ unit_cost, quantity, fee_bps: cfg.fee_bps, gst_bps: cfg.gst_bps })
    if (!(price.amount > 0)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This quantity comes to nothing to pay. Enter a larger quantity.")
    }

    const trusted = !!partner.materials_on_account
    let terms: "prepaid" | "on_account" = input.terms ?? (trusted ? "on_account" : "prepaid")
    if (terms === "on_account") {
      const refusal = onAccountRefusal({
        enabled: trusted,
        unlimited: partner.materials_on_account_unlimited === true,
        limit: partner.materials_on_account_limit,
        outstanding: await onAccountOutstanding(container, input.producer_partner_id),
        amount: price.amount,
      })
      if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
    } else {
      terms = "prepaid"
    }

    const plan: AttachPlan = {
      producer_partner_id: input.producer_partner_id,
      design_id: input.design_id,
      inventory_item_id: offer.inventory_item_id,
      raw_material_id: offer.raw_material_id,
      title: offer.title,
      unit: offer.unit,
      source: offer.source,
      earmark_id: offer.earmark_id,
      location_id: offer.location_id,
      maker_partner_id: makerId,
      quantity,
      per_piece_quantity: input.per_piece_quantity ? q6(input.per_piece_quantity) : null,
      unit_cost,
      list_unit_cost: packs ? offer.unit_cost : null,
      pack_size: packs ? offer.pack!.size : null,
      pack_discount_percent: packs ? offer.pack!.discount_percent : null,
      pack_discount_from_supplier: packs ? offer.pack_from_supplier : null,
      fee_bps: cfg.fee_bps,
      gst_bps: cfg.gst_bps,
      ...price,
      terms,
      freight_producer_share: input.freight_terms_shown && producerPaysCourier() ? 1 : null,
      expires_at: terms === "prepaid" ? new Date(Date.now() + cfg.hold_days * 86400000).toISOString() : null,
      // Held for the producer at ANOTHER maker: not cloth for this sample.
      for_sample_response_id: forMaker && (noMinimum || offer.source !== "earmark") ? input.sample_response_id! : null,
    }
    return new StepResponse(plan)
  }
)

/** The bill and its line, the line still `claiming` (it holds nothing yet). */
const billMaterialStep = createStep(
  "bill-jyt-material",
  async (plan: AttachPlan, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const bill = await svc.createPurchaseBills({
      buyer_partner_id: plan.producer_partner_id,
      currency_code: JYT_MATERIAL_CURRENCY,
      total: plan.amount,
      payment_mode: "full",
      deposit_pct: null,
      metadata: { source: "jyt_material", terms: plan.terms },
    })
    const line = await svc.createPurchaseBillMaterials({
      bill_id: bill.id,
      design_id: plan.design_id,
      producer_partner_id: plan.producer_partner_id,
      inventory_item_id: plan.inventory_item_id,
      raw_material_id: plan.raw_material_id,
      title: plan.title,
      unit: plan.unit,
      source: plan.source,
      earmark_id: plan.earmark_id,
      location_id: plan.location_id,
      maker_partner_id: plan.maker_partner_id,
      quantity: plan.quantity,
      planned_total_added: false,
      freight_producer_share: plan.freight_producer_share,
      unit_cost: plan.unit_cost,
      list_unit_cost: plan.list_unit_cost,
      pack_size: plan.pack_size,
      pack_discount_percent: plan.pack_discount_percent,
      pack_discount_from_supplier: plan.pack_discount_from_supplier,
      fee_bps: plan.fee_bps,
      gst_bps: plan.gst_bps,
      cost_amount: plan.cost_amount,
      fee_amount: plan.fee_amount,
      gst_amount: plan.gst_amount,
      amount: plan.amount,
      terms: plan.terms,
      status: "claiming",
      expires_at: plan.expires_at ? new Date(plan.expires_at) : null,
      for_sample_response_id: plan.for_sample_response_id,
    })
    const out = { bill_id: bill.id as string, line_id: line.id as string }
    return new StepResponse(out, out)
  },
  async (comp, { container }) => {
    if (!comp) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    try {
      await svc.deletePurchaseBillMaterials(comp.line_id)
      await svc.deletePurchaseBills(comp.bill_id)
    } catch {
      /* best-effort rollback */
    }
  }
)

/** Win the stock under the row lock, or stop here (the bill and line above are then removed). */
const claimMaterialStep = createStep(
  "claim-jyt-material",
  async (input: { line_id: string; terms: "prepaid" | "on_account"; producer_partner_id: string }, { container }) => {
    await claimMaterialLine(container, {
      line_id: input.line_id,
      next_status: input.terms === "on_account" ? "active" : "awaiting_payment",
      on_account_for: input.terms === "on_account" ? input.producer_partner_id : null,
    })
    return new StepResponse(true)
  }
)

const holdMaterialStep = createStep(
  "hold-jyt-material",
  async (input: { line_id: string; plan: AttachPlan }, { container }) => {
    // Fabric drawn from an earmark is already held by the earmark's own reservation.
    if (input.plan.source === "earmark") return new StepResponse<string | null, string | null>(null, null)
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const reservationId = await createLineReservation(
      container,
      { id: input.line_id, inventory_item_id: input.plan.inventory_item_id, design_id: input.plan.design_id, producer_partner_id: input.plan.producer_partner_id },
      input.plan.location_id,
      input.plan.quantity
    )
    await svc.updatePurchaseBillMaterials({ id: input.line_id, reservation_id: reservationId })
    return new StepResponse<string | null, string | null>(reservationId, reservationId)
  },
  async (reservationId, { container }) => {
    if (!reservationId) return
    const inventory: any = container.resolve(Modules.INVENTORY)
    await inventory.deleteReservationItems([reservationId]).catch(() => null)
  }
)

const addToDesignStep = createStep(
  "add-jyt-material-to-design",
  async (input: { line_id: string; plan: AttachPlan }, { container }) => {
    const { previous, stated_line_ids } = await addLineToDesign(container, {
      id: input.line_id,
      design_id: input.plan.design_id,
      inventory_item_id: input.plan.inventory_item_id,
      per_piece_quantity: input.plan.per_piece_quantity,
      location_id: input.plan.location_id,
    })
    return new StepResponse(true, { stated_line_ids, design_id: input.plan.design_id, inventory_item_id: input.plan.inventory_item_id, previous })
  },
  async (comp, { container }) => {
    if (!comp) return
    await restoreDesignLink(container, comp.design_id, comp.inventory_item_id, comp.previous).catch(() => null)
    await undoMetresStated(container, comp.stated_line_ids).catch(() => null)
  }
)

/** On account: the fabric is the producer's now, so it can start for the maker at once. */
const startOnAccountMaterialStep = createStep(
  "start-on-account-jyt-material",
  async (input: { line_id: string }, { container }) => {
    const out = await ensureLineTransfer(container, input.line_id).catch(() => ({ transfer_id: null, reason: "failed" }))
    return new StepResponse(out)
  }
)

export const attachJytMaterialWorkflow = createWorkflow(
  "attach-jyt-material",
  function (input: AttachJytMaterialInput) {
    const plan = validateAttachStep(input)
    const billed = billMaterialStep(plan)
    claimMaterialStep(transform({ billed, plan }, ({ billed, plan }) => ({
        line_id: billed.line_id,
        terms: plan.terms,
        producer_partner_id: plan.producer_partner_id,
      })))
    const linePlan = transform({ billed, plan }, ({ billed, plan }) => ({ line_id: billed.line_id, plan }))
    holdMaterialStep(linePlan)
    addToDesignStep(linePlan)

    when({ plan }, ({ plan }) => plan.terms === "prepaid").then(() => {
      openPurchaseBillPaymentStep(
        transform({ billed, input }, ({ billed, input }) => ({ bill_id: billed.bill_id, buyer_partner_id: input.producer_partner_id }))
      )
    })
    when({ plan }, ({ plan }) => plan.terms === "on_account").then(() => {
      startOnAccountMaterialStep(transform({ billed }, ({ billed }) => ({ line_id: billed.line_id })))
    })

    return new WorkflowResponse({ bill_id: billed.bill_id, line_id: billed.line_id, terms: plan.terms })
  }
)
