/**
 * #2947 — the ONE next step on a partner's own design.
 *
 * The founder's dogfood (#2956): "the UI is very fragmented", "show it as the
 * next step on the design page". The page had the pieces (materials, the
 * production plan, bills, checks) in separate cards and left the partner to
 * work out which one mattered now.
 *
 * Pure: everything is derived from state the page already loads (the design's
 * material lines, JYT material lines, and the estimate requests with their
 * bills and jobs). No new status vocabulary is stored anywhere; the panel and
 * the milestone row both read from here, so they cannot disagree.
 */

/** The fields of an estimate this rule reads (a subset of `MakerEstimate`). */
export type NextStepEstimate = {
  response_id: string
  maker: { id: string; name: string | null }
  state: "awaiting" | "declined" | "firm" | "expired" | "accepted" | "turned_down" | string
  total?: number | null
  job?: { maker_run_id: string; maker_run_status: string; producer_run_id: string | null } | null
  bill?: {
    id: string
    job_status?: string
    /** `fault_asked` / `fault_with_jyt`: whose mistake a failed sample is, is being settled. */
    job_state?: string
    due_now?: { kind: string; amount: number } | null
    balance_on_hold?: boolean
    quality_check_task_id?: string | null
    quality_checked_at?: string | null
    rework_task_id?: string | null
    pay_link?: string | null
  } | null
}

/** The fields of an estimate request this rule reads (a subset of `EstimateRequest`). */
export type NextStepRequest = {
  id: string
  created_at: string
  after_request_id?: string | null
  facets: { technique: string; quantity: number }
  estimates: NextStepEstimate[]
  /** Taken back: no longer part of the plan. */
  cancelled_at?: string | null
  purpose?: string | null
  /** A sample: may the producer decide on it now? */
  sample?: { can_decide: boolean } | null
}

export type NextStepJytLine = { id: string; status: string; pay_link?: string | null }

export type NextStepInput = {
  /** Material lines on the design (its own materials and JYT's, together). */
  materials: number
  /** JYT material lines, to spot one that is waiting for money. */
  jytLines?: NextStepJytLine[]
  requests: NextStepRequest[]
}

export type NextStepKey =
  /** Nothing on the design yet says what it is made of. */
  | "add_materials"
  /** No maker has been asked. */
  | "ask_makers"
  /** Makers were asked; none has answered with a price yet. */
  | "wait_for_estimates"
  /** At least one maker sent a price that still holds. */
  | "choose_estimate"
  /** Every maker said no, or every price ran out. */
  | "ask_again"
  /** An estimate is accepted; the maker gets the job once the money is in. */
  | "pay_deposit"
  /** Paid; the payment is being confirmed, the job is not with the maker yet. */
  | "confirming_payment"
  /** The maker has the job and must say yes before starting. */
  | "wait_for_maker"
  /** A later stage, paid, waiting for the earlier stage's pieces. */
  | "wait_for_pieces"
  /** The maker is working. */
  | "in_production"
  /** The maker finished; the check task is not there yet. */
  | "wait_for_check"
  /** The maker finished; JYT inspects the pieces for the partner. */
  | "wait_for_inspection"
  /** The maker finished; the partner checks the work. */
  | "check_work"
  /** The sample passed the check; go on with the full order, or stop. */
  | "decide_sample"
  /** The check failed; the maker is reworking the pieces. */
  | "wait_for_rework"
  /** The sample failed the check; its maker, then JYT, says whose mistake it is. */
  | "wait_for_answer"
  /** The price waits: a sample of the same work comes first. */
  | "wait_for_sample"
  /** Money is due now (the balance, after the check). */
  | "pay_balance"
  /** JYT fabric set aside for this design is waiting for money. */
  | "pay_material"
  /** Every stage is finished, checked and paid. */
  | "done"

/** `act` = the partner does something now; `wait` = someone else does. */
export type NextStepKind = "act" | "wait" | "done"

export type NextStep = {
  key: NextStepKey
  kind: NextStepKind
  /** 1-based stage this step is about; null when it is not about one stage. */
  stage: number | null
  /** How many stages the plan has (0 = nobody asked yet). */
  stages: number
  requestId: string | null
  /** The estimate this step is about (the accepted one), if any. */
  estimate: NextStepEstimate | null
  /** The work this stage is, as the technique slug (e.g. `hand_embroidery`). */
  technique: string | null
  /** Makers still to answer / prices to choose from, for the wording. */
  count: number
  /** The JYT material line to pay, for `pay_material`. */
  jytLine: NextStepJytLine | null
}

export type StageEntry<R extends NextStepRequest = NextStepRequest> = {
  request: R
  stage: number
  after: number | null
}

/**
 * #2935 — the requests in STAGE order: a request with no earlier stage (or
 * whose earlier stage is gone) starts a chain; each later stage follows the
 * one it comes after. Oldest chain first.
 */
export const orderStages = <R extends NextStepRequest>(requests: R[]): StageEntry<R>[] => {
  const byCreated = [...requests].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const ids = new Set(byCreated.map((r) => r.id))
  const out: StageEntry<R>[] = []
  const stageOf = new Map<string, number>()
  const visit = (r: R, after: number | null) => {
    if (stageOf.has(r.id)) return
    const stage = out.length + 1
    stageOf.set(r.id, stage)
    out.push({ request: r, stage, after })
    for (const next of byCreated.filter((x) => x.after_request_id === r.id)) visit(next, stage)
  }
  for (const r of byCreated) {
    if (!r.after_request_id || !ids.has(r.after_request_id)) visit(r, null)
  }
  // Anything left (a loop that should not exist) still shows.
  for (const r of byCreated) visit(r, null)
  return out
}

/** Its price was given again with a sample: that newer order is the one in the plan. */
const isReplaced = (r: NextStepRequest) =>
  r.estimates.some((e) => e.state === "replaced") &&
  !r.estimates.some((e) => ["awaiting", "firm", "accepted", "waiting_sample"].includes(e.state))

/** When a stage was finished, checked and closed; null while it is not. */
const closedAt = (r: NextStepRequest): string | null => {
  const e = r.estimates.find((x) => x.state === "accepted")
  return e?.job?.maker_run_status === "completed" ? e.bill?.quality_checked_at ?? null : null
}

/**
 * The same design ordered again. A plan started after EVERY earlier stage was
 * finished and checked is a new round, so its stages count from 1 and the next
 * step reads it alone. Until then a new request is one more stage of the plan
 * in hand. Oldest round first; each request is in exactly one.
 */
export const orderRounds = <R extends NextStepRequest>(requests: R[]): R[][] => {
  const chains: R[][] = []
  for (const { request, after } of orderStages(requests.filter((r) => !r.cancelled_at && !isReplaced(r)))) {
    if (after == null || !chains.length) chains.push([request])
    else chains[chains.length - 1].push(request)
  }
  const rounds: R[][] = []
  for (const chain of chains) {
    const round = rounds[rounds.length - 1]
    const startedAfter = (r: R) => {
      const closed = closedAt(r)
      return !!closed && Date.parse(closed) <= Date.parse(chain[0].created_at)
    }
    if (round && !round.every(startedAfter)) round.push(...chain)
    else rounds.push([...chain])
  }
  return rounds
}

export const latestRound = <R extends NextStepRequest>(requests: R[]): R[] => orderRounds(requests).pop() ?? []

export type StageStep = { key: NextStepKey; kind: NextStepKind; estimate: NextStepEstimate | null; count: number }

const step = (key: NextStepKey, kind: NextStepKind, estimate: NextStepEstimate | null = null, count = 0): StageStep => ({
  key,
  kind,
  estimate,
  count,
})

/** Is this stage a paid job (its maker has, or had, the work)? */
const isJob = (r: NextStepRequest) => r.estimates.some((e) => e.state === "accepted" && !!e.job)

/**
 * Where ONE stage stands. `earlierIsJob` is false when this stage comes after
 * another that is not a paid job yet: the server refuses to accept a later
 * stage before the earlier one, so choosing a price there is not the next step.
 */
export const stageStep = (r: NextStepRequest, earlierIsJob = true): StageStep => {
  const accepted = r.estimates.find((e) => e.state === "accepted") ?? null

  if (!accepted) {
    const firm = r.estimates.filter((e) => e.state === "firm" && e.total != null)
    const awaiting = r.estimates.filter((e) => e.state === "awaiting")
    if (firm.length) {
      // Blocked behind the earlier stage: wait, do not offer a dead button.
      return earlierIsJob ? step("choose_estimate", "act", null, firm.length) : step("wait_for_estimates", "wait", null, 0)
    }
    if (r.estimates.some((e) => e.state === "waiting_sample")) return step("wait_for_sample", "wait")
    if (awaiting.length) return step("wait_for_estimates", "wait", null, awaiting.length)
    return step("ask_again", "act")
  }

  const bill = accepted.bill ?? null
  const job = accepted.job ?? null

  if (!job) {
    return bill?.due_now ? step("pay_deposit", "act", accepted) : step("confirming_payment", "wait", accepted)
  }

  const status = job.maker_run_status
  if (status === "cancelled" || status === "awaiting_reassignment") return step("ask_again", "act", accepted)

  // Money that can be paid now comes before any waiting (the balance is on
  // hold until the work is checked, so this never jumps ahead of the check).
  if (bill?.due_now && !bill.balance_on_hold) return step("pay_balance", "act", accepted)

  if (status === "completed") {
    if (bill && !bill.quality_checked_at) {
      if (bill.job_state?.startsWith("fault_")) return step("wait_for_answer", "wait", accepted)
      if (bill.job_state === "with_jyt_inspection") return step("wait_for_inspection", "wait", accepted)
      if (bill.rework_task_id) return step("wait_for_rework", "wait", accepted)
      if (bill.quality_check_task_id) return step("check_work", "act", accepted)
      return step("wait_for_check", "wait", accepted)
    }
    if (r.sample?.can_decide) return step("decide_sample", "act", accepted)
    return step("done", "done", accepted)
  }
  if (status === "sent_to_partner") return step("wait_for_maker", "wait", accepted)
  if (status === "approved") return step("wait_for_pieces", "wait", accepted)
  return step("in_production", "wait", accepted)
}

/**
 * Every stage, in stage order, with where it stands. `blocked` is true when
 * the stage has a price but cannot be accepted yet (the earlier stage is not
 * a paid job). The board's stage cards and the next step both read this.
 */
export const stageSteps = <R extends NextStepRequest>(requests: R[]) => {
  const stages = orderStages(requests)
  const byId = new Map(stages.map((s) => [s.request.id, s.request]))
  return stages.map((s) => {
    const earlier = s.request.after_request_id ? byId.get(s.request.after_request_id) : undefined
    const earlierIsJob = earlier ? isJob(earlier) : true
    return { ...s, step: stageStep(s.request, earlierIsJob), blocked: !earlierIsJob }
  })
}

/**
 * The one next step for the design.
 *
 * Order of precedence:
 *  1. nothing asked yet → add materials, then ask makers;
 *  2. the first stage (in stage order) where the partner must act;
 *  3. JYT fabric waiting for money (it is only held for a few days);
 *  4. the first stage that is waiting on someone else;
 *  5. everything finished.
 */
export const designNextStep = (input: NextStepInput): NextStep => {
  const requests = latestRound(input.requests)
  const stages = orderStages(requests)
  const unpaidLine =
    (input.jytLines ?? []).find((l) => l.status === "awaiting_payment" && !!l.pay_link) ?? null
  const base = { stages: stages.length, jytLine: null as NextStepJytLine | null }
  const plain = (key: NextStepKey, kind: NextStepKind): NextStep => ({
    ...base,
    key,
    kind,
    stage: null,
    requestId: null,
    estimate: null,
    technique: null,
    count: 0,
  })

  if (!stages.length) {
    return input.materials > 0 ? plain("ask_makers", "act") : plain("add_materials", "act")
  }

  const steps = stageSteps(requests)
  const of = (s: (typeof steps)[number]): NextStep => ({
    ...base,
    key: s.step.key,
    kind: s.step.kind,
    stage: s.stage,
    requestId: s.request.id,
    estimate: s.step.estimate,
    technique: s.request.facets.technique,
    count: s.step.count,
  })

  const act = steps.find((s) => s.step.kind === "act")
  if (act) return of(act)
  if (unpaidLine) return { ...plain("pay_material", "act"), jytLine: unpaidLine }
  const wait = steps.find((s) => s.step.kind === "wait")
  if (wait) return of(wait)
  // The first stage names the round, for "Order again".
  return { ...plain("done", "done"), requestId: stages[0].request.id }
}

export type MilestoneKey = "materials" | "ask" | "accept" | "make" | "check"
export type Milestone = { key: MilestoneKey; done: boolean; current: boolean }

/**
 * The whole path on one line (materials → ask → accept and pay → making →
 * check), so the partner sees how far along the design is. The first one not
 * done is the current one.
 */
export const designMilestones = (input: NextStepInput): Milestone[] => {
  const requests = latestRound(input.requests)
  const accepted = requests.flatMap((r) => r.estimates.filter((e) => e.state === "accepted"))
  const jobs = accepted.filter((e) => !!e.job)
  const everyStageIsJob = requests.length > 0 && requests.every(isJob)
  const done: Record<MilestoneKey, boolean> = {
    materials: input.materials > 0,
    ask: requests.length > 0,
    accept: everyStageIsJob,
    make: everyStageIsJob && jobs.every((e) => e.job!.maker_run_status === "completed"),
    check: everyStageIsJob && jobs.every((e) => !!e.bill?.quality_checked_at),
  }
  const order: MilestoneKey[] = ["materials", "ask", "accept", "make", "check"]
  const next = order.find((k) => !done[k])
  return order.map((key) => ({ key, done: done[key], current: key === next }))
}

/** The ask form, filled in from an earlier order: a stage's request, or the producer's run of one job. */
export const orderAgainPath = (designId: string, from: string) =>
  `/designs/${designId}/estimate-request?again=${encodeURIComponent(from)}`

/** What a button for a step does. The label and the look are the renderer's. */
export type StepActionSpec =
  /** Go to a page inside the app. */
  | { type: "link"; to: string; label: "action"; primary: boolean }
  /** Open a payment page outside the app. */
  | { type: "external"; href: string; label: "action"; primary: true }
  /** Scroll to the stage on this page. */
  | { type: "scroll"; requestId: string; label: "action"; primary: boolean }
  /** Pay what is due on the accepted estimate's bill (the label is the amount). */
  | { type: "pay"; responseId: string; primary: true }

/**
 * The buttons for a step: at most one main one. Links are absolute, because the design page
 * also renders nested under an order where the design's child routes do not
 * exist. Both the list card and the board's band render from this.
 */
export const nextStepActions = (step: NextStep, designId: string): StepActionSpec[] => {
  const base = `/designs/${designId}`
  const job = step.estimate?.job?.producer_run_id
  switch (step.key) {
    case "add_materials":
      return [{ type: "link", to: `${base}/add-inventory`, label: "action", primary: true }]
    case "ask_makers":
    case "ask_again":
      return [{ type: "link", to: `${base}/estimate-request`, label: "action", primary: true }]
    case "choose_estimate":
    case "decide_sample":
      return step.requestId ? [{ type: "scroll", requestId: step.requestId, label: "action", primary: true }] : []
    case "wait_for_estimates":
    case "wait_for_sample":
      return step.requestId ? [{ type: "scroll", requestId: step.requestId, label: "action", primary: false }] : []
    case "pay_deposit":
    case "pay_balance":
      return step.estimate ? [{ type: "pay", responseId: step.estimate.response_id, primary: true }] : []
    case "check_work": {
      const taskId = step.estimate?.bill?.quality_check_task_id
      return taskId ? [{ type: "link", to: `/tasks/${taskId}`, label: "action", primary: true }] : []
    }
    case "pay_material":
      return step.jytLine?.pay_link
        ? [{ type: "external", href: step.jytLine.pay_link, label: "action", primary: true }]
        : []
    case "wait_for_maker":
    case "wait_for_pieces":
    case "in_production":
    case "wait_for_check":
    case "wait_for_inspection":
    case "wait_for_rework":
    case "wait_for_answer":
      return job ? [{ type: "link", to: `/production-runs/${job}`, label: "action", primary: false }] : []
    case "done":
      return step.requestId ? [{ type: "link", to: orderAgainPath(designId, step.requestId), label: "action", primary: false }] : []
    default:
      return []
  }
}
