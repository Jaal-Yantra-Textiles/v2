/**
 * #3062 — staff record that a seller was sent the rest of buyer payments JYT
 * collected for their dedicated instance. A workflow because one bank
 * transfer is written onto several payment rows that must stand or fall
 * together: a failure half-way leaves none of them marked paid.
 */
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import {
  recordSellerPayout,
  undoSellerPayout,
  type SellerPayoutInput,
  type SellerPayoutUndo,
} from "../../lib/jyt-link-seller-payouts"

export type RecordSellerPayoutWorkflowInput = SellerPayoutInput & { partner_id: string }

export const recordSellerPayoutStep = createStep(
  "record-link-seller-payout",
  async ({ partner_id, ...input }: RecordSellerPayoutWorkflowInput, { container }) => {
    const { undo, ...payout } = await recordSellerPayout(container, partner_id, input)
    return new StepResponse(payout, undo)
  },
  async (undo: SellerPayoutUndo | undefined, { container }) => {
    await undoSellerPayout(container, undo)
  }
)

export const recordSellerPayoutWorkflow = createWorkflow(
  "record-link-seller-payout",
  (input: RecordSellerPayoutWorkflowInput) => new WorkflowResponse(recordSellerPayoutStep(input))
)
