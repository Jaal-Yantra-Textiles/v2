import { stageQuantity, type OrderDraft, type StageDraft, toBatchPayload } from "./estimate-request-draft"

/** JYT's paid inspection: its report, and what the ask form needs to say its price. Pure. */
export type InspectionReport = {
  id: string
  result: "passed" | "failed"
  notes: string | null
  photos: string[]
  measurements: Array<{ what: string; asked: number | null; found: number; unit: string }>
  created_at: string
}

export type JobInspection = {
  price: { fee: number; gst: number; amount: number }
  /** The maker has finished and the report is not in yet. */
  waiting_since: string | null
  inspected_at: string | null
  /** Oldest first; a later one follows a rework. */
  reports: InspectionReport[]
}

/** The server's figures, so the words never disagree with the bill. */
export type InspectionRule = {
  sample_fee: number
  low_percent: number
  low_up_to: number
  high_percent: number
  least_fee: number
  gst_percent: number
}

export type DraftInspectionQuestion = {
  purpose: "production" | "sample"
  quantity: number
  materials?: NonNullable<ReturnType<typeof toBatchPayload>["stages"][number]["facets"]["materials"]>
  after_request_id: string | null
  makers: Array<{ maker_id: string; price: number | null }>
}

/**
 * What to ask the server for the form as it stands: the last stage, which is
 * the one inspected. With earlier stages in the same form their makers' prices
 * are not known, so no price is sent and no amount is guessed.
 */
export const draftInspectionQuestion = (stages: StageDraft[], order: OrderDraft, afterRequestId?: string | null): DraftInspectionQuestion | null => {
  const last = stages[stages.length - 1]
  if (!last || !stageQuantity(last)) return null
  const sent = toBatchPayload(stages, afterRequestId, order).stages
  const alone = stages.length === 1
  return {
    purpose: order.purpose,
    quantity: stageQuantity(last),
    ...(sent[sent.length - 1].facets.materials ? { materials: sent[sent.length - 1].facets.materials } : {}),
    after_request_id: (alone && afterRequestId) || null,
    makers: last.makers.map((m) => ({
      maker_id: m.id,
      price: alone && m.rate ? m.rate.each * stageQuantity(last) + m.rate.setup : null,
    })),
  }
}
