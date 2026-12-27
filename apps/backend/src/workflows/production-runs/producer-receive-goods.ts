import { MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, emitEventStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { partnerOwnLocationIds, retrieveRunForProducer } from "../../lib/producer-run-access"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { assertReceivableTransfer, receiveGoodsTransferWorkflow } from "./receive-goods-transfer"

/**
 * The producer confirms the maker's finished pieces reached THEM — the last
 * hop of the shared producer ↔ maker flow, which had no partner door: only
 * JYT staff could receive a run's transfer.
 *
 * Steps (Medusa primitives):
 *  1. `acquireLockStep` on the transfer: a double tap waits, then reads the
 *     transfer as received;
 *  2. check: the caller is the run's producer and the transfer goes to one of
 *     the producer's own warehouses (else 404). Already received → nothing
 *     moves again and the first receipt is returned (idempotent);
 *  3. `when` not yet received → the existing `receiveGoodsTransferWorkflow`
 *     as a step (it moves the stock, repoints reservations, stamps the
 *     transfer). One implementation of a receipt, not two;
 *  4. `releaseLockStep`, then `emitEventStep`: the event goes out only once
 *     the workflow has succeeded; the maker is told by its subscriber.
 *
 * Nothing here needs a compensation of its own: the only write is inside the
 * receive workflow, and a failure before it moves nothing. The lock is
 * released by `acquireLockStep`'s own compensation on failure.
 */
export type ProducerReceiveGoodsInput = {
  run_id: string
  transfer_id: string
  producer_partner_id: string
  received_quantity?: number
  notes?: string | null
}

export const PRODUCER_RECEIVED_GOODS_EVENT = "production_run.goods_received_by_producer"

/** PURE: may this producer receive this transfer? Throws 404 when it is not theirs to receive. */
export function assertProducerMayReceive(
  transfer: { id?: string; production_run_id?: string; to_location_id?: string | null } | null,
  runId: string,
  transferId: string,
  producerLocationIds: string[]
): void {
  if (!transfer || transfer.production_run_id !== runId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Goods transfer ${transferId} not found on production run ${runId}.`)
  }
  if (!transfer.to_location_id || !producerLocationIds.includes(transfer.to_location_id)) {
    // Goods going to a customer, a JYT warehouse or the next maker are received there, not by the producer.
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Goods transfer ${transferId} is not coming to one of your warehouses.`
    )
  }
}

const checkProducerReceiptStep = createStep(
  "check-producer-goods-receipt",
  async (input: ProducerReceiveGoodsInput, { container }) => {
    const run: any = await retrieveRunForProducer(container, input.run_id, input.producer_partner_id)
    const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const transfer: any = await transfers.retrieveGoodsTransfer(input.transfer_id).catch(() => null)
    assertProducerMayReceive(transfer, run.id, input.transfer_id, await partnerOwnLocationIds(container, input.producer_partner_id))
    if (transfer.status === "delivered") {
      return new StepResponse({
        already_received: true,
        maker_partner_id: run.partner_id as string,
        design_id: (run.design_id ?? null) as string | null,
        received_quantity: Number(transfer.received_quantity ?? 0),
      })
    }
    // Cancelled (or anything else not receivable): the receive workflow's own refusal, worded once.
    assertReceivableTransfer(transfer, run.id, input.transfer_id)
    return new StepResponse({
      already_received: false,
      maker_partner_id: run.partner_id as string,
      design_id: (run.design_id ?? null) as string | null,
      received_quantity: null as number | null,
    })
  }
)

export const producerReceiveGoodsWorkflow = createWorkflow(
  "producer-receive-run-goods",
  function (input: ProducerReceiveGoodsInput) {
    const key = transform({ input }, ({ input }) => `run-goods-receipt:${input.transfer_id}`)
    acquireLockStep({ key, timeout: 15, ttl: 60 })

    const check = checkProducerReceiptStep(input)

    const receipt = when("producer-receipt-is-new", { check }, ({ check }) => !check.already_received).then(() =>
      receiveGoodsTransferWorkflow.runAsStep({
        input: transform({ input }, ({ input }) => ({
          run_id: input.run_id,
          transfer_id: input.transfer_id,
          received_quantity: input.received_quantity,
          notes: input.notes ?? null,
          actor_id: input.producer_partner_id,
          actor_type: "partner" as const,
        })),
      })
    )

    releaseLockStep({ key })

    const out = transform({ input, check, receipt }, ({ input, check, receipt }) => ({
      transfer_id: input.transfer_id,
      run_id: input.run_id,
      already_received: check.already_received,
      received_quantity: check.already_received ? check.received_quantity : Number((receipt as any)?.received_quantity ?? 0),
      moved: check.already_received ? false : !!(receipt as any)?.moved,
      maker_partner_id: check.maker_partner_id,
      producer_partner_id: input.producer_partner_id,
      design_id: check.design_id,
    }))

    when("producer-receipt-announce", { check }, ({ check }) => !check.already_received).then(() => {
      emitEventStep({
        eventName: PRODUCER_RECEIVED_GOODS_EVENT,
        data: transform({ out }, ({ out }) => ({
          run_id: out.run_id,
          transfer_id: out.transfer_id,
          maker_partner_id: out.maker_partner_id,
          producer_partner_id: out.producer_partner_id,
          received_quantity: out.received_quantity,
        })),
      })
    })

    return new WorkflowResponse(out)
  }
)
