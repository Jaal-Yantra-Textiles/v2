import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import * as flows from "@medusajs/medusa/core-flows"

import {
  assertActionOnOpenEdit,
  assertAddedItems,
  assertEditKeepsBalance,
  assertEditNumbers,
  assertItemsOnOrder,
} from "../../../lib/partner-order-edits"
import {
  assertNotWorkOrder,
  assertStoreOwnsShippingTarget,
  partnerStoreLocationIds,
  tryGetPartnerSalesChannelId,
  validatePartnerOrderEntityOwnership,
  validatePartnerOrderOwnership,
} from "../helpers"
import { personOrPartner } from "../../../lib/partner-actor"

/**
 * Returns, claims and exchanges of a partner's own orders: admin's routes,
 * workflow for workflow, with the ids proved to be the partner's first.
 *
 * Core trusts its caller here: it looks up lines, variants, shipping options
 * and locations by id alone. And the ids it acts on (`claim_id`, `return_id`…)
 * travel in the same input as the body, so they are always written LAST: a
 * body that names one must never replace the one that was checked.
 */
export type RmaKind = "return" | "claim" | "exchange"
type Req = AuthenticatedMedusaRequest<any>
type Handler = (req: Req, res: MedusaResponse) => Promise<void>

const KINDS = {
  return: { entity: "return", idKey: "return_id", list: "returns" },
  claim: { entity: "order_claim", idKey: "claim_id", list: "claims" },
  exchange: { entity: "order_exchange", idKey: "exchange_id", list: "exchanges" },
} as const

const RETURN_DETAIL = [
  "id",
  "order_id",
  "exchange_id",
  "claim_id",
  "display_id",
  "location_id",
  "order_version",
  "status",
  "metadata",
  "no_notification",
  "refund_amount",
  "created_by",
  "created_at",
  "updated_at",
  "canceled_at",
  "requested_at",
  "received_at",
]

/**
 * Everything `?fields=` may name, per kind. Core's admin routes take any path;
 * an open list would let a partner walk through links into other records.
 */
export const RMA_FIELDS: Record<RmaKind, string[]> = {
  return: [
    ...RETURN_DETAIL,
    "items",
    "items.reason",
    "items.item",
    "items.item.variant",
    "items.item.variant.product",
    "shipping_methods",
  ],
  claim: [
    "id",
    "type",
    "order_id",
    "return_id",
    "display_id",
    "order_version",
    "refund_amount",
    "no_notification",
    "created_by",
    "created_at",
    "updated_at",
    "canceled_at",
    "additional_items",
    "additional_items.item",
    "claim_items",
    "claim_items.reason",
    "claim_items.item",
    "return",
    "return.items",
  ],
  exchange: [
    "id",
    "order_id",
    "return_id",
    "display_id",
    "order_version",
    "difference_due",
    "allow_backorder",
    "no_notification",
    "created_by",
    "created_at",
    "updated_at",
    "canceled_at",
    "additional_items",
    "additional_items.item",
    "return",
    "return.items",
  ],
}

/** What these reads returned before they followed admin's defaults; kept so no caller loses a field. */
export const RMA_EXTRA_DETAIL: Record<RmaKind, string[]> = {
  return: ["items.item.*", "shipping_methods.*"],
  claim: ["return.*", "return.items.*"],
  exchange: ["return.*", "return.items.*"],
}

const graph = (req: Req): any => req.scope.resolve(ContainerRegistrationKeys.QUERY)

const readOne = async (req: Req, kind: RmaKind, id: string | null | undefined, fields: string[]): Promise<any> => {
  if (!id) return undefined
  const { data } = await graph(req).graph({ entity: KINDS[kind].entity, fields, filters: { id } })
  return data?.[0]
}

const RETURN_FIELDS = [...RETURN_DETAIL, "items.*", "items.reason.*"]

type Owned = { id: string; orderId: string; store: any; returnId: string | null }

/** The claim, exchange or return in the path is on one of the partner's shop orders, or 404. */
const own = async (req: Req, kind: RmaKind): Promise<Owned> => {
  const { id } = req.params
  const { store, orderId } = await validatePartnerOrderEntityOwnership(req.auth_context, kind, id, req.scope)
  await assertNotWorkOrder(orderId, req.scope)
  if (kind === "return") return { id, orderId, store, returnId: id }
  const row = await readOne(req, kind, id, ["id", "return_id"])
  return { id, orderId, store, returnId: row?.return_id ?? null }
}

const assertOwnLocation = async (req: Req, store: any, locationId: string | null | undefined): Promise<void> => {
  if (!locationId) return
  if (!(await partnerStoreLocationIds(store, req.scope)).has(locationId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Location not found for this store")
  }
}

/** Every id and number a body may carry, checked wherever it appears. */
const assertBody = async (req: Req, { store, orderId }: Pick<Owned, "store" | "orderId">, body: any): Promise<void> => {
  assertEditNumbers(body, "positive")
  await assertOwnLocation(req, store, body.location_id)
  if (body.shipping_option_id) {
    await assertStoreOwnsShippingTarget(store, { shippingOptionId: body.shipping_option_id }, req.scope)
  }
  const rows: any[] = body.items ?? []
  for (const row of rows) assertEditNumbers(row, "positive")
  const lines = rows.filter((r) => r.id !== undefined).map((r) => r.id)
  if (lines.length) await assertItemsOnOrder(req.scope, orderId, lines)
  if (rows.some((r) => r.variant_id !== undefined)) {
    await assertAddedItems(req.scope, store?.default_sales_channel_id, body)
  }
}

/**
 * Claims and exchanges add lines and shipping, which moves an order's total,
 * so an order on a deposit refuses them as it refuses an order edit. Taking a
 * staged change back out is always allowed.
 */
const assertMayChange = (req: Req, kind: RmaKind, orderId: string) =>
  kind === "return" ? Promise.resolve() : assertEditKeepsBalance(req.scope, orderId)

// ───────────────────────────── the routes ─────────────────────────────

export const listRma = (kind: RmaKind): Handler => async (req, res) => {
  const { entity, list } = KINDS[kind]
  const { take = 15, skip = 0 } = (req.queryConfig?.pagination ?? {}) as any
  const { salesChannelId } = await tryGetPartnerSalesChannelId(req.auth_context, req.scope)
  if (!salesChannelId) {
    res.json({ [list]: [], count: 0, offset: skip, limit: take })
    return
  }
  const { data, metadata } = await graph(req).graph({
    entity,
    fields: req.queryConfig.fields,
    // The channel goes last: no filter of the caller's can widen it.
    filters: { ...(req.filterableFields as any), order: { sales_channel_id: salesChannelId } },
    pagination: req.queryConfig.pagination,
  })
  res.json({
    [list]: data ?? [],
    count: metadata?.count ?? (data ?? []).length,
    offset: metadata?.skip ?? skip,
    limit: metadata?.take ?? take,
  })
}

export const getRma = (kind: RmaKind): Handler => async (req, res) => {
  await validatePartnerOrderEntityOwnership(req.auth_context, kind, req.params.id, req.scope)
  res.status(200).json({ [kind]: await readOne(req, kind, req.params.id, req.queryConfig.fields) })
}

/** Open a return, claim or exchange. Nothing about the order changes yet. */
export const beginRma = (kind: RmaKind): Handler => async (req, res) => {
  const body = req.validatedBody
  const { store } = await validatePartnerOrderOwnership(req.auth_context, body.order_id, req.scope)
  await assertNotWorkOrder(body.order_id, req.scope)
  await assertMayChange(req, kind, body.order_id)
  await assertOwnLocation(req, store, body.location_id)

  const begin = {
    return: flows.beginReturnOrderWorkflow,
    claim: flows.beginClaimOrderWorkflow,
    exchange: flows.beginExchangeOrderWorkflow,
  }[kind] as any
  const { result } = await begin(req.scope).run({ input: { ...body, created_by: await personOrPartner(req) } })

  const orders: any = req.scope.resolve(Modules.ORDER)
  const [order, row] = await Promise.all([
    orders.retrieveOrder(result.order_id),
    readOne(req, kind, result[KINDS[kind].idKey], req.queryConfig.fields),
  ])
  res.json({ order, [kind]: row })
}

type Step = {
  flow: any
  /** The ids core acts on. Written after the body, whatever the body says. */
  ids: (o: Owned) => Record<string, unknown>
  /** Which record admin's route answers with, next to `order_preview`. */
  answers?: RmaKind
}

/** Add something to an open return, claim or exchange. */
const add = (kind: RmaKind, step: Step): Handler => async (req, res) => {
  const o = await own(req, kind)
  await assertMayChange(req, kind, o.orderId)
  await assertBody(req, o, req.validatedBody)
  const { result } = await step.flow(req.scope).run({ input: { ...req.validatedBody, ...step.ids(o) } })
  await answer(req, res, kind, step, result)
}

/** Change one staged action of an open return, claim or exchange. */
const change = (kind: RmaKind, step: Step): Handler => async (req, res) => {
  const o = await own(req, kind)
  await assertActionOnOpenEdit(req.scope, o.orderId, req.params.actionId)
  await assertMayChange(req, kind, o.orderId)
  await assertBody(req, o, req.validatedBody)
  const { result } = await step.flow(req.scope).run({
    input: { data: { ...req.validatedBody }, ...step.ids(o), action_id: req.params.actionId },
  })
  await answer(req, res, kind, step, result)
}

/** Take one staged action back out. */
const remove = (kind: RmaKind, step: Step): Handler => async (req, res) => {
  const o = await own(req, kind)
  await assertActionOnOpenEdit(req.scope, o.orderId, req.params.actionId)
  const { result } = await step.flow(req.scope).run({ input: { ...step.ids(o), action_id: req.params.actionId } })
  await answer(req, res, kind, step, result)
}

const answer = async (req: Req, res: MedusaResponse, kind: RmaKind, step: Step, preview: any) => {
  const answers = step.answers ?? kind
  // The first item sent back on a claim or exchange makes its return, so its id is read again.
  const row =
    answers === kind
      ? await readOne(req, kind, req.params.id, req.queryConfig.fields)
      : await readOne(req, "return", (await readOne(req, kind, req.params.id, ["id", "return_id"]))?.return_id, RETURN_FIELDS)
  res.json({ order_preview: preview, [answers]: row })
}

const CONFIRM = {
  return: flows.confirmReturnRequestWorkflow,
  claim: flows.confirmClaimRequestWorkflow,
  exchange: flows.confirmExchangeRequestWorkflow,
} as Record<RmaKind, any>

/** Make it real: the lines, shipping and stock change now, and so does what is owed. */
export const confirmRma = (kind: RmaKind): Handler => async (req, res) => {
  const o = await own(req, kind)
  await assertMayChange(req, kind, o.orderId)
  const { result } = await CONFIRM[kind](req.scope).run({
    input: { [KINDS[kind].idKey]: o.id, confirmed_by: await personOrPartner(req) },
  })
  const row = await readOne(req, kind, o.id, [...req.queryConfig.fields, ...(kind === "return" ? [] : ["return_id"])])
  if (kind === "return") {
    res.json({ order_preview: result, return: row })
    return
  }
  res.json({ order_preview: result, [kind]: row, return: await readOne(req, "return", row?.return_id, RETURN_FIELDS) })
}

const DISCARD = {
  return: flows.cancelReturnRequestWorkflow,
  claim: flows.cancelBeginOrderClaimWorkflow,
  exchange: flows.cancelBeginOrderExchangeWorkflow,
} as Record<RmaKind, any>

/** Drop one that was opened but not confirmed. */
export const discardRma = (kind: RmaKind): Handler => async (req, res) => {
  const o = await own(req, kind)
  await DISCARD[kind](req.scope).run({ input: { [KINDS[kind].idKey]: o.id } })
  res.status(200).json({ id: o.id, object: kind, deleted: true })
}

const CANCEL = {
  return: flows.cancelReturnWorkflow,
  claim: flows.cancelOrderClaimWorkflow,
  exchange: flows.cancelOrderExchangeWorkflow,
} as Record<RmaKind, any>

/** Undo a confirmed one. */
export const cancelRma = (kind: RmaKind): Handler => async (req, res) => {
  const o = await own(req, kind)
  const { result } = await CANCEL[kind](req.scope).run({
    input: { ...req.validatedBody, [KINDS[kind].idKey]: o.id, canceled_by: req.auth_context.actor_id },
  })
  res.status(200).json({ [kind]: result })
}

const onReturn = (o: Owned) => ({ return_id: o.returnId })
const onClaim = (o: Owned) => ({ claim_id: o.id })
const onExchange = (o: Owned) => ({ exchange_id: o.id })
const onClaimReturn = (o: Owned) => ({ return_id: o.returnId, claim_id: o.id })
const onExchangeReturn = (o: Owned) => ({ return_id: o.returnId, exchange_id: o.id })

export const returnSteps = {
  addItems: add("return", { flow: flows.requestItemReturnWorkflow, ids: onReturn }),
  changeItem: change("return", { flow: flows.updateRequestItemReturnWorkflow, ids: onReturn }),
  removeItem: remove("return", { flow: flows.removeItemReturnActionWorkflow, ids: onReturn }),
  addShipping: add("return", { flow: flows.createReturnShippingMethodWorkflow, ids: onReturn }),
  changeShipping: change("return", { flow: flows.updateReturnShippingMethodWorkflow, ids: onReturn }),
  removeShipping: remove("return", { flow: flows.removeReturnShippingMethodWorkflow, ids: onReturn }),
  /** Admin's POST /admin/returns/:id: where the goods come back to. */
  update: add("return", { flow: flows.updateReturnWorkflow, ids: onReturn }),
  receiveItems: add("return", { flow: flows.receiveItemReturnRequestWorkflow, ids: onReturn }),
  changeReceived: change("return", { flow: flows.updateReceiveItemReturnRequestWorkflow, ids: onReturn }),
  removeReceived: remove("return", { flow: flows.removeItemReceiveReturnActionWorkflow, ids: onReturn }),
  dismissItems: add("return", { flow: flows.dismissItemReturnRequestWorkflow, ids: onReturn }),
  changeDismissed: change("return", { flow: flows.updateReceiveItemReturnRequestWorkflow, ids: onReturn }),
  removeDismissed: remove("return", { flow: flows.removeItemReceiveReturnActionWorkflow, ids: onReturn }),
}

/** The parcel is here: open the count. */
export const beginReceive: Handler = async (req, res) => {
  const o = await own(req, "return")
  const { result } = await flows.beginReceiveReturnWorkflow(req.scope).run({
    input: { ...req.validatedBody, return_id: o.id } as any,
  })
  const orders: any = req.scope.resolve(Modules.ORDER)
  const [order, row] = await Promise.all([
    orders.retrieveOrder((result as any).order_id),
    readOne(req, "return", o.id, req.queryConfig.fields),
  ])
  res.json({ order, return: row })
}

/** Finish the count: what can be sold goes back in stock and the order's total drops. No money moves. */
export const confirmReceive: Handler = async (req, res) => {
  const o = await own(req, "return")
  const { result } = await flows
    .confirmReturnReceiveWorkflow(req.scope)
    .run({ input: { return_id: o.id, confirmed_by: await personOrPartner(req) } })
    .catch((e: any) => {
      // Core throws a bare Error here, which a caller sees as a 500.
      if (!String(e?.message).startsWith("Cannot receive the Return at location")) throw e
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Choose which location the goods came back to. It must be one that stocks these products."
      )
    })
  res.json({ order_preview: result, return: await readOne(req, "return", o.id, req.queryConfig.fields) })
}

/** Drop a count that was not finished. The return itself stays. */
export const discardReceive: Handler = async (req, res) => {
  const o = await own(req, "return")
  await flows.cancelReturnReceiveWorkflow(req.scope).run({ input: { return_id: o.id } })
  res.status(200).json({ id: o.id, object: "return", deleted: true })
}

export const claimSteps = {
  addClaimItems: add("claim", { flow: flows.orderClaimItemWorkflow, ids: onClaim }),
  changeClaimItem: change("claim", { flow: flows.updateClaimItemWorkflow, ids: onClaim }),
  removeClaimItem: remove("claim", { flow: flows.removeItemClaimActionWorkflow, ids: onClaim }),
  addInbound: add("claim", { flow: flows.orderClaimRequestItemReturnWorkflow, ids: onClaimReturn, answers: "return" }),
  changeInbound: change("claim", { flow: flows.updateRequestItemReturnWorkflow, ids: onClaimReturn, answers: "return" }),
  removeInbound: remove("claim", { flow: flows.removeItemReturnActionWorkflow, ids: onReturn, answers: "return" }),
  addInboundShipping: add("claim", { flow: flows.createClaimShippingMethodWorkflow, ids: onClaimReturn, answers: "return" }),
  changeInboundShipping: change("claim", { flow: flows.updateReturnShippingMethodWorkflow, ids: onReturn }),
  removeInboundShipping: remove("claim", { flow: flows.removeClaimShippingMethodWorkflow, ids: onClaim, answers: "return" }),
  addOutbound: add("claim", { flow: flows.orderClaimAddNewItemWorkflow, ids: onClaim }),
  changeOutbound: change("claim", { flow: flows.updateClaimAddItemWorkflow, ids: onClaim }),
  removeOutbound: remove("claim", { flow: flows.removeAddItemClaimActionWorkflow, ids: onClaim }),
  addOutboundShipping: add("claim", { flow: flows.createClaimShippingMethodWorkflow, ids: onClaim }),
  changeOutboundShipping: change("claim", { flow: flows.updateClaimShippingMethodWorkflow, ids: onClaim }),
  removeOutboundShipping: remove("claim", { flow: flows.removeClaimShippingMethodWorkflow, ids: onClaim }),
}

export const exchangeSteps = {
  addInbound: add("exchange", { flow: flows.orderExchangeRequestItemReturnWorkflow, ids: onExchangeReturn, answers: "return" }),
  changeInbound: change("exchange", { flow: flows.updateRequestItemReturnWorkflow, ids: onExchangeReturn, answers: "return" }),
  removeInbound: remove("exchange", { flow: flows.removeItemReturnActionWorkflow, ids: onReturn, answers: "return" }),
  addInboundShipping: add("exchange", { flow: flows.createExchangeShippingMethodWorkflow, ids: onExchangeReturn, answers: "return" }),
  changeInboundShipping: change("exchange", { flow: flows.updateReturnShippingMethodWorkflow, ids: onReturn }),
  removeInboundShipping: remove("exchange", { flow: flows.removeReturnShippingMethodWorkflow, ids: onReturn, answers: "return" }),
  addOutbound: add("exchange", { flow: flows.orderExchangeAddNewItemWorkflow, ids: onExchange }),
  changeOutbound: change("exchange", { flow: flows.updateExchangeAddItemWorkflow, ids: onExchange }),
  removeOutbound: remove("exchange", { flow: flows.removeItemExchangeActionWorkflow, ids: onExchange }),
  addOutboundShipping: add("exchange", { flow: flows.createExchangeShippingMethodWorkflow, ids: onExchange }),
  changeOutboundShipping: change("exchange", { flow: flows.updateExchangeShippingMethodWorkflow, ids: onExchange }),
  removeOutboundShipping: remove("exchange", { flow: flows.removeExchangeShippingMethodWorkflow, ids: onExchange }),
}
