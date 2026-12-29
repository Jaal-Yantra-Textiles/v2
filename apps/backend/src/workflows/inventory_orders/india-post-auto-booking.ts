import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { INDIA_POST_JOB_GIVE_UP_MS } from "../../lib/courier-booking/booker"
import { checkCourierBooking, startCourierBooking } from "../../lib/courier-booking/book"
import type { CourierBookingStatus } from "../../lib/courier-booking/rules"

export { INDIA_POST_AUTO_BOOK_EVENT } from "./lib/india-post-proxy"

/**
 * Runs one saved India Post booking in the background: ask the booker once,
 * then look every minute until there is an answer. The rules and the record
 * are in `lib/courier-booking`; this only keeps time.
 */

const WAIT_INTERVAL_S = 60
/** A little longer than the give-up, which ends the wait first. */
const WAIT_MAX_RETRIES = Math.ceil(INDIA_POST_JOB_GIVE_UP_MS / 1000 / WAIT_INTERVAL_S) + 10

const startIndiaPostBookingStep = createStep(
  "start-india-post-bot-booking",
  async (input: { bookingId: string }, { container }) =>
    new StepResponse((await startCourierBooking(container, input.bookingId)).status)
)

const waitIndiaPostBookingStep = createStep(
  { name: "wait-india-post-bot-booking", maxRetries: WAIT_MAX_RETRIES, retryInterval: WAIT_INTERVAL_S },
  async (input: { bookingId: string; started: CourierBookingStatus }, { container }) => {
    const status =
      input.started === "booking" ? (await checkCourierBooking(container, input.bookingId)).status : input.started
    if (status === "booking") throw new Error("India Post is still being booked")
    return new StepResponse(status)
  }
)

export const indiaPostAutoBookWorkflow = createWorkflow("india-post-auto-book", (input: { bookingId: string }) => {
  const started = startIndiaPostBookingStep(input)
  const result = waitIndiaPostBookingStep({ bookingId: input.bookingId, started }).config({ backgroundExecution: true })
  return new WorkflowResponse(result)
})
