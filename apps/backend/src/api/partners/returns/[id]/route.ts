import { getRma, returnSteps } from "../../lib/order-rma"

export const GET = getRma("return")

/** Where the goods come back to. `/request` does the same, for callers that already use it. */
export const POST = returnSteps.update
