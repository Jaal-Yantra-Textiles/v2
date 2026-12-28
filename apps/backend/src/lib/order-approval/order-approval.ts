import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { ORDER_APPROVAL_MODULE } from "../../modules/order-approval"
import { approvalUnusableReason, decideApproval } from "../../modules/order-approval/lib/decide"
import {
  APPROVAL_TTL_DAYS,
  approvalExpiryFrom,
  generateApprovalToken,
  hashApprovalToken,
} from "../../modules/order-approval/lib/token"
import { houseStorefrontOrigin } from "../../modules/partner-quote/lib/quote-link"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { DESIGN_MODULE } from "../../modules/designs"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { sendNotificationEmailWorkflow } from "../../workflows/email/workflows/send-notification-email"
import { requestOrderBalanceWorkflow } from "../../workflows/payments/request-order-balance"

/** Where the "customer approved / rejected" email goes. */
export const ORDER_DESK_EMAIL = "b2borders@jaalyantra.com"

/**
 * The customer's finished-goods approval (#2463).
 *
 * We send a no-login link with photos of the finished batch; the customer
 * approves or rejects it once. A rejection is recorded and we are alerted —
 * nothing goes to the partner. An approval is recorded, we are alerted, and if
 * the order has a paid deposit with the balance still to collect, the balance
 * is raised and the customer is sent the pay link (founder, 2026-10-27).
 */

type Photo = { url: string; filename?: string | null }

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|avif)(\?|$)/i

/** PURE: the image media attached to a set of production runs, de-duplicated. */
export function photosFromRuns(runs: Array<{ metadata?: Record<string, any> | null }>): Photo[] {
  const seen = new Set<string>()
  const out: Photo[] = []
  for (const run of runs) {
    const media = Array.isArray(run?.metadata?.attached_media) ? run.metadata!.attached_media : []
    for (const m of media) {
      const url = typeof m?.url === "string" ? m.url : ""
      if (!url || seen.has(url)) continue
      const isImage =
        (typeof m?.mime_type === "string" && m.mime_type.startsWith("image/")) ||
        IMAGE_EXT.test(url)
      if (!isImage) continue
      seen.add(url)
      out.push({ url, filename: m?.filename ?? null })
    }
  }
  return out
}

/** PURE: the image files on a design (design.media_files), de-duplicated. */
export function photosFromDesign(design: { media_files?: any } | null | undefined): Photo[] {
  const files = Array.isArray(design?.media_files) ? design!.media_files : []
  const seen = new Set<string>()
  const out: Photo[] = []
  for (const f of files) {
    const url = typeof f?.url === "string" ? f.url : ""
    if (!url || seen.has(url)) continue
    const isImage =
      (typeof f?.mime_type === "string" && f.mime_type.startsWith("image/")) || IMAGE_EXT.test(url)
    if (!isImage) continue
    seen.add(url)
    out.push({ url, filename: null })
  }
  return out
}

/**
 * PURE: the piece's name as the customer should read it. Design-order lines
 * are named "<Customer> – <piece>" ("Sreeni Vasan – Trouser, beige twill
 * cotton"); the customer's own name is dropped. Only an en dash splits, so
 * "Jacket & Trouser - Design No 4" stays whole.
 */
export function pieceTitle(title: string | null | undefined): string {
  const t = typeof title === "string" ? title.trim() : ""
  const at = t.indexOf(" – ")
  const rest = at > 0 ? t.slice(at + 3).trim() : ""
  return rest || t
}

/**
 * PURE: after a piece is approved, is every line of the order now approved?
 * The balance is asked for only then — approving the trouser must not bill for
 * the blazer still on the loom (Sreeni, 2026-12-20). A whole-order approval
 * covers every line.
 */
export function piecesApproval(
  orderItemIds: string[],
  approvals: Array<{ status: string; order_line_item_id?: string | null }>
): { approved: number; total: number; all: boolean } {
  const lines = Array.from(new Set(orderItemIds.filter(Boolean)))
  const done = approvals.filter((a) => a.status === "approved")
  if (done.some((a) => !a.order_line_item_id)) {
    return { approved: lines.length, total: lines.length, all: lines.length > 0 }
  }
  const approvedLines = new Set(done.map((a) => a.order_line_item_id as string))
  const approved = lines.filter((id) => approvedLines.has(id)).length
  return { approved, total: lines.length, all: lines.length > 0 && approved === lines.length }
}

type LineFacts = { id: string; quantity?: number | null; metadata?: Record<string, any> | null }
type RunFacts = { order_line_item_id?: string | null; status?: string | null }

/**
 * PURE: the lines that need the customer's approval — made-to-order and still
 * on the order. A line counts when it is tied to a design, has a run, or was
 * already asked about. A ready-made line (a stock scarf) never will be, and a
 * line an order edit removed stays on the order with quantity 0; counting
 * either would keep "every piece approved" from ever completing.
 */
export function linesNeedingApproval(
  lines: LineFacts[],
  runs: RunFacts[],
  approvals: Array<{ order_line_item_id?: string | null }>
): string[] {
  const withRun = new Set(runs.map((r) => r.order_line_item_id).filter(Boolean))
  const asked = new Set(approvals.map((a) => a.order_line_item_id).filter(Boolean))
  return Array.from(
    new Set(
      lines
        .filter((l) => l?.id && Number(l.quantity ?? 0) > 0)
        .filter((l) => !!l.metadata?.design_id || withRun.has(l.id) || asked.has(l.id))
        .map((l) => l.id)
    )
  )
}

/**
 * PURE: which of these lines are not finished. A line is finished when it has
 * at least one completed run and no run still open (cancelled runs ignored).
 * A line has ONE top-level run (unique index) with its stages under it, all
 * carrying the line — so "stitching done, embroidery still on the frame" is
 * NOT finished, and approving it would approve work nobody has seen.
 */
export function unfinishedLines(
  lineIds: string[],
  runs: RunFacts[]
): Array<{ id: string; open: number; completed: number }> {
  const out: Array<{ id: string; open: number; completed: number }> = []
  for (const id of lineIds) {
    const mine = runs.filter((r) => r.order_line_item_id === id && r.status !== "cancelled")
    const completed = mine.filter((r) => r.status === "completed").length
    const open = mine.length - completed
    if (!completed || open) out.push({ id, open, completed })
  }
  return out
}

const customerName = (order: any): string => {
  const first = order?.customer?.first_name || order?.shipping_address?.first_name
  return (typeof first === "string" && first.trim()) || "there"
}

const formatMoney = (amount: number | null | undefined, currency: string | null | undefined) => {
  if (amount === null || amount === undefined || !currency) return ""
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(Number(amount))
  } catch {
    return `${amount} ${currency.toUpperCase()}`
  }
}

async function loadOrder(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "email",
      "currency_code",
      "customer.first_name",
      "shipping_address.first_name",
      "shipping_address.country_code",
      "items.id",
      "items.title",
      "items.quantity",
      "items.thumbnail",
      "items.metadata",
    ],
    filters: { id: orderId },
  })
  return data?.[0] ?? null
}

/** Send a NON-throwing email; returns whether the provider accepted it. */
async function trySend(
  container: any,
  to: string,
  template: string,
  data: Record<string, any>
): Promise<boolean> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const run = await sendNotificationEmailWorkflow(container).run({
      input: { to, template, data } as any,
      throwOnError: false,
    })
    if (run?.errors?.length) {
      logger?.warn?.(
        `[order-approval] ${template} to ${to} not sent: ${run.errors
          .map((e: any) => e?.error?.message || e?.message)
          .join("; ")}`
      )
      return false
    }
    return true
  } catch (e: any) {
    logger?.warn?.(`[order-approval] ${template} to ${to} not sent: ${e?.message ?? e}`)
    return false
  }
}

export type RequestOrderApprovalInput = {
  order_id: string
  /** One piece: this run's order line (its design and runs). */
  production_run_id?: string | null
  /** One piece: this order line. Ignored when production_run_id is given. */
  order_line_item_id?: string | null
  photo_urls?: string[] | null
  note?: string | null
  sent_by?: string | null
  /**
   * Send even though the piece (or, for a whole-order request, the order) is
   * not finished. Off by default: approving unfinished work can raise the
   * balance for pieces nobody has seen.
   */
  allow_unfinished?: boolean | null
  now?: Date
}

export async function requestOrderApproval(container: any, input: RequestOrderApprovalInput) {
  const now = input.now ?? new Date()
  const approvals: any = container.resolve(ORDER_APPROVAL_MODULE)

  const order = await loadOrder(container, input.order_id)
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${input.order_id} not found`)
  }
  if (!order.email) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Order #${order.display_id} has no customer email to send the approval request to.`
    )
  }

  const piece = await resolvePiece(container, order, input)

  const orderRuns: any[] =
    (await container
      .resolve(PRODUCTION_RUNS_MODULE)
      .listProductionRuns(
        { order_id: [order.id] },
        { select: ["id", "status", "order_line_item_id", "metadata"], take: 500 }
      )) ?? []
  const existing: any[] = await approvals.listForOrder(order.id)

  // Is what we are asking about finished? A piece: every run on its line. The
  // whole order: every line that needs approval.
  if (!input.allow_unfinished) {
    const scope = piece
      ? [piece.order_line_item_id]
      : linesNeedingApproval(order.items ?? [], orderRuns, existing)
    const unfinished = unfinishedLines(scope, orderRuns)
    if (unfinished.length) {
      const titles = new Map((order.items ?? []).map((i: any) => [i.id, pieceTitle(i.title)]))
      const what = unfinished
        .map((u) => {
          const name = titles.get(u.id) || u.id
          return u.completed
            ? `${name} (${u.open} of ${u.open + u.completed} runs not finished)`
            : `${name} (no finished run)`
        })
        .join("; ")
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        piece
          ? `"${piece.item_title}" is not finished yet: ${what}. Approving it would approve work the customer has not seen. Send anyway only if that is what you mean.`
          : `Order #${order.display_id} is not finished: ${what}. An approval of the whole order raises the balance for all of it. Send one piece instead, or send anyway only if that is what you mean.`
      )
    }
  }

  const given = (input.photo_urls ?? []).filter((u) => typeof u === "string" && u.trim())
  let photos: Photo[]
  if (given.length) {
    photos = given.map((url) => ({ url: url.trim() }))
  } else {
    const runs = piece
      ? orderRuns.filter((r) => r.order_line_item_id === piece.order_line_item_id)
      : orderRuns
    photos = photosFromRuns(runs)
    // A piece with no photos on its runs falls back to its design's photos —
    // where the founder attaches them from the design page.
    if (!photos.length && piece?.design_id) {
      const design = await container
        .resolve(DESIGN_MODULE)
        .retrieveDesign(piece.design_id, { select: ["id", "media_files"] })
        .catch(() => null)
      photos = photosFromDesign(design)
    }
  }
  if (!photos.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      piece
        ? `No photos to show for "${piece.item_title}": none are attached to its runs or its design. ` +
            "Attach photos to the run or the design, or pass photo_urls."
        : `No photos to show: none are attached to order #${order.display_id}'s production runs. ` +
            "Attach photos to the run, or pass photo_urls."
    )
  }

  const origin = houseStorefrontOrigin()
  if (!origin) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "No storefront domain is configured (ROOT_DOMAIN / FRONTEND_URL), so no approval link can be built."
    )
  }

  // One open request per order (or per piece): a newer one replaces the older
  // link, so the customer can't answer a request we no longer stand behind.
  // A piece's request replaces only that piece's; a whole-order one replaces all.
  const open = existing.filter(
    (a: any) =>
      a.status === "pending" &&
      (!piece || a.order_line_item_id === piece.order_line_item_id)
  )
  if (open.length) {
    await approvals.updateOrderApprovals(
      open.map((a: any) => ({ id: a.id, status: "superseded" }))
    )
  }

  const token = generateApprovalToken()
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim() : null
  const created = await approvals.createOrderApprovals({
    order_id: order.id,
    order_line_item_id: piece?.order_line_item_id ?? null,
    production_run_id: piece?.production_run_id ?? null,
    design_id: piece?.design_id ?? null,
    item_title: piece?.item_title ?? null,
    token_hash: token.hash,
    status: "pending",
    photos,
    note,
    sent_to: order.email,
    sent_by: input.sent_by ?? null,
    expires_at: approvalExpiryFrom(now),
  })
  const approval = Array.isArray(created) ? created[0] : created

  const country = String(order.shipping_address?.country_code || "in").toLowerCase()
  const approvalUrl = `${origin}/${country}/approvals/${token.raw}`

  const emailed = await trySend(container, order.email, "order-approval-request", {
    _order_id: order.id,
    customer_name: customerName(order),
    order_display_id: order.display_id,
    item_title: piece?.item_title ?? null,
    approval_url: approvalUrl,
    note,
    ttl_days: APPROVAL_TTL_DAYS,
    current_year: now.getFullYear(),
  })

  return {
    id: approval.id,
    order_id: order.id,
    order_line_item_id: piece?.order_line_item_id ?? null,
    item_title: piece?.item_title ?? null,
    status: approval.status,
    photos,
    sent_to: order.email,
    expires_at: approval.expires_at,
    superseded: open.map((a: any) => a.id),
    approval_url: approvalUrl,
    emailed,
  }
}

type Piece = {
  order_line_item_id: string
  production_run_id: string | null
  design_id: string | null
  item_title: string
}

/**
 * Which piece a request is for, or null for the whole order. A run names its
 * order line; a line names its runs. Either must belong to this order.
 */
async function resolvePiece(
  container: any,
  order: any,
  input: RequestOrderApprovalInput
): Promise<Piece | null> {
  const runId = input.production_run_id?.trim() || null
  let lineId = input.order_line_item_id?.trim() || null
  if (!runId && !lineId) return null

  const runsService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  let run: any = null
  if (runId) {
    run = await runsService
      .retrieveProductionRun(runId, {
        select: ["id", "order_id", "order_line_item_id", "design_id"],
      })
      .catch(() => null)
    if (!run) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
    }
    if (run.order_id !== order.id) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Run ${runId} is not for order #${order.display_id}.`
      )
    }
    if (!run.order_line_item_id) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Run ${runId} is not tied to a line of order #${order.display_id}, so it can't be approved as one piece. Send it for the whole order instead.`
      )
    }
    lineId = run.order_line_item_id
  }

  const item = (order.items ?? []).find((i: any) => i.id === lineId)
  if (!item) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Line ${lineId} is not on order #${order.display_id}.`
    )
  }

  if (!run) {
    const runs = await runsService.listProductionRuns(
      { order_id: [order.id], order_line_item_id: [lineId] },
      { select: ["id", "design_id", "parent_run_id"], take: 50 }
    )
    // The top run of the line (stages hang under it); any run's design will do.
    run = (runs ?? []).find((r: any) => !r.parent_run_id) ?? (runs ?? [])[0] ?? null
  }

  let title = pieceTitle(item.title)
  if (!title && run?.design_id) {
    const design = await container
      .resolve(DESIGN_MODULE)
      .retrieveDesign(run.design_id, { select: ["id", "name"] })
      .catch(() => null)
    title = pieceTitle(design?.name)
  }

  return {
    order_line_item_id: lineId as string,
    production_run_id: run?.id ?? null,
    design_id: run?.design_id ?? null,
    item_title: title || "your piece",
  }
}

/** What the customer's page shows. Never the hash, never another order's data. */
export async function getApprovalForToken(container: any, rawToken: string, now = new Date()) {
  const approvals: any = container.resolve(ORDER_APPROVAL_MODULE)
  const approval = rawToken ? await approvals.findByTokenHash(hashApprovalToken(rawToken)) : null
  if (!approval) return null

  const order = await loadOrder(container, approval.order_id)
  const unusable = approvalUnusableReason(approval, now)
  return {
    status: approval.status,
    answerable: !unusable,
    unavailable_reason: unusable && unusable.refusal !== "already_decided" ? unusable.message : null,
    order_display_id: order?.display_id ?? null,
    customer_name: customerName(order),
    // A piece's request shows that piece only.
    scope: approval.order_line_item_id ? "piece" : "order",
    item_title: approval.item_title ?? null,
    items: (order?.items ?? [])
      .filter((i: any) => !approval.order_line_item_id || i.id === approval.order_line_item_id)
      .map((i: any) => ({
      title: i.title,
      quantity: Number(i.quantity),
      thumbnail: i.thumbnail ?? null,
    })),
    photos: approval.photos ?? [],
    note: approval.note ?? null,
    expires_at: approval.expires_at ?? null,
    decided_at: approval.decided_at ?? null,
    decision_reason: approval.decision_reason ?? null,
    balance_pay_url: approval.balance_pay_url ?? null,
  }
}

export async function decideOrderApproval(
  container: any,
  input: { token: string; decision: unknown; reason: unknown; now?: Date }
) {
  const now = input.now ?? new Date()
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const approvals: any = container.resolve(ORDER_APPROVAL_MODULE)

  const approval = input.token
    ? await approvals.findByTokenHash(hashApprovalToken(input.token))
    : null
  const decision = decideApproval({
    approval,
    decision: input.decision,
    reason: input.reason,
    now,
  })
  if (!decision.ok) {
    const type =
      decision.refusal === "not_found"
        ? MedusaError.Types.NOT_FOUND
        : decision.refusal === "bad_decision" || decision.refusal === "reason_required"
          ? MedusaError.Types.INVALID_DATA
          : MedusaError.Types.NOT_ALLOWED
    throw new MedusaError(type, decision.message)
  }

  await approvals.updateOrderApprovals({
    id: approval.id,
    status: decision.decision,
    decided_at: now,
    decision_reason: decision.reason,
  })

  const order = await loadOrder(container, approval.order_id)
  let balanceSummary = "no balance on this order"
  let payUrl: string | null = null

  // A piece's approval asks for the balance only once every piece is approved.
  let piecesWait: string | null = null
  if (decision.decision === "approved" && approval.order_line_item_id) {
    const all = await approvals.listForOrder(approval.order_id)
    const runs =
      (await container
        .resolve(PRODUCTION_RUNS_MODULE)
        .listProductionRuns(
          { order_id: [approval.order_id] },
          { select: ["id", "order_line_item_id"], take: 500 }
        )) ?? []
    const progress = piecesApproval(
      linesNeedingApproval(order?.items ?? [], runs, all),
      // The row we just updated may read back stale; count it as approved.
      all.map((a: any) => (a.id === approval.id ? { ...a, status: "approved" } : a))
    )
    if (!progress.all) {
      piecesWait =
        `${progress.approved} of ${progress.total} pieces approved — ` +
        "the balance waits until every piece is approved (or raise it by hand)"
    }
  }

  if (decision.decision === "approved" && piecesWait) {
    balanceSummary = piecesWait
  } else if (decision.decision === "approved") {
    try {
      const schedule = await container
        .resolve(PAYMENT_SCHEDULE_MODULE)
        .findByOrderId(approval.order_id)
      if (!schedule) {
        balanceSummary = "no deposit on this order — nothing raised"
      } else if (schedule.deposit_status !== "paid") {
        balanceSummary = `deposit is ${schedule.deposit_status} — balance not raised`
      } else if (schedule.balance_status === "paid") {
        balanceSummary = "balance already paid"
      } else {
        const { result } = await requestOrderBalanceWorkflow(container).run({
          input: { order_id: approval.order_id, requested_by: "customer_approval" },
        })
        const out = result as any
        payUrl = out?.pay_url ?? null
        const amount = out?.plan?.collectable ? out.plan.amount : null
        const currency = out?.plan?.collectable ? out.plan.currency_code : null
        if (payUrl) {
          await approvals.updateOrderApprovals({ id: approval.id, balance_pay_url: payUrl })
          balanceSummary = `${formatMoney(amount, currency) || "balance"} raised — link sent to the customer`
          if (out?.raised) {
            try {
              await container.resolve(Modules.EVENT_BUS).emit({
                name: "order.balance_due",
                data: {
                  id: approval.order_id,
                  order_id: approval.order_id,
                  payment_schedule_id: schedule.id,
                  amount,
                  currency_code: currency,
                  pay_url: payUrl,
                  trigger: "customer_approval",
                },
              })
            } catch (e: any) {
              logger?.warn?.(`[order-approval] balance_due emit failed: ${e?.message ?? e}`)
            }
          }
          if (order?.email) {
            const sent = await trySend(container, order.email, "order-approval-balance-due", {
              _order_id: order.id,
              customer_name: customerName(order),
              order_display_id: order.display_id,
              balance_amount: formatMoney(amount, currency) || "the balance",
              pay_url: payUrl,
              current_year: now.getFullYear(),
            })
            if (!sent) balanceSummary += " (⚠️ the email did not send — share the link by hand)"
          }
        } else {
          balanceSummary = `balance not raised: ${out?.plan?.reason ?? "no reason given"}`
        }
      }
    } catch (e: any) {
      // The approval itself is recorded; a failed balance must reach a human.
      balanceSummary = `⚠️ raising the balance failed: ${e?.message ?? e}`
      logger?.warn?.(`[order-approval] ${approval.id}: ${balanceSummary}`)
    }
  }

  if (decision.decision === "cancel_requested") {
    // A request, not a cancellation: the maker may already have started the
    // rest, so stopping the money is the founder's call (cancel-remaining).
    balanceSummary =
      "the customer asks to cancel the work not yet made — the balance is NOT stopped. " +
      "Confirm with 'Cancel remaining work' on the order (cancel_order_remaining), then edit the order to remove what will not be made."
  }

  // Our alert. The feed is the source of truth; the email is a courtesy.
  const name = customerName(order)
  // Reads as "<name> <verb> order #N" in the title and the email subject.
  const verb =
    decision.decision === "cancel_requested"
      ? "asked to cancel the rest of"
      : decision.decision
  const needsAction = decision.decision !== "approved"
  const what = approval.item_title ? ` "${approval.item_title}" on` : ""
  const title = `${name} ${verb}${what} order #${order?.display_id ?? ""}`
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: {
        title,
        description: decision.reason
          ? `"${decision.reason}" — ${balanceSummary}`
          : balanceSummary,
        metadata: {
          kind: "order_approval_decided",
          order_id: approval.order_id,
          order_approval_id: approval.id,
          order_line_item_id: approval.order_line_item_id ?? null,
          item_title: approval.item_title ?? null,
          decision: decision.decision,
          reason: decision.reason,
          balance_pay_url: payUrl,
          severity: needsAction ? "warning" : "info",
          action_required: needsAction,
        },
      },
    })
  } catch (e: any) {
    logger?.warn?.(`[order-approval] feed alert failed for ${approval.id}: ${e?.message ?? e}`)
  }

  // Our order desk. An env override exists for other deployments; prod sets
  // none, which left this email going nowhere (2026-10-28).
  const adminTo = process.env.ADMIN_NOTIFY_EMAIL || ORDER_DESK_EMAIL
  if (adminTo) {
    const backendUrl = process.env.MEDUSA_ADMIN_BACKEND_URL || process.env.BACKEND_URL || ""
    await trySend(container, adminTo, "order-approval-decided", {
      customer_name: name,
      order_display_id: order?.display_id ?? "",
      decision: approval.item_title ? `${verb} "${approval.item_title}" on` : verb,
      reason: decision.reason,
      balance_summary: balanceSummary,
      admin_order_url: backendUrl
        ? `${backendUrl.replace(/\/$/, "")}/app/orders/${approval.order_id}`
        : "",
      current_year: now.getFullYear(),
    })
  }

  logger?.info?.(
    `[order-approval] ${approval.id} order=${approval.order_id} ${decision.decision} — ${balanceSummary}`
  )

  return {
    status: decision.decision,
    decided_at: now,
    balance_pay_url: payUrl,
  }
}


/**
 * PURE: which lines a fulfilment should mark approved (2026-12-20). Shipping a
 * piece is our word that it is right; the approval chain must say so, or the
 * "every piece approved" count never completes for a piece the customer never
 * answered about.
 *
 * Only made-to-order pieces: a line tied to a design, or any line of an order
 * that already has approval requests. A plain retail line has no chain to keep.
 * A line already approved is left alone. Only a line shipped IN FULL counts:
 * 1 of 3 shirts in the box does not approve the other two. `shipped_quantity`
 * is across every non-cancelled fulfilment of the order, so the last parcel
 * of a split shipment closes it.
 */
export function linesApprovedByFulfilment(
  lines: Array<{ id: string; design_linked: boolean; quantity?: number; shipped_quantity?: number }>,
  approvals: Array<{ status: string; order_line_item_id?: string | null }>
): string[] {
  const orderHasChain = approvals.length > 0
  const done = approvals.filter((a) => a.status === "approved")
  if (done.some((a) => !a.order_line_item_id)) return [] // whole order approved
  const approved = new Set(done.map((a) => a.order_line_item_id))
  const shippedInFull = (l: { quantity?: number; shipped_quantity?: number }) =>
    l.quantity === undefined || (Number(l.quantity) > 0 && Number(l.shipped_quantity ?? 0) >= Number(l.quantity))
  return Array.from(
    new Set(
      lines
        .filter((l) => l.id && (l.design_linked || orderHasChain) && !approved.has(l.id))
        .filter(shippedInFull)
        .map((l) => l.id)
    )
  )
}

/**
 * A fulfilment records an approval for each made-to-order piece it ships.
 * Sends nothing and raises no balance (dispatch has its own balance rule). Any
 * open customer link for that piece is superseded. Never throws.
 */
export async function recordApprovalsOnFulfilment(
  container: any,
  input: { order_id: string; fulfillment_id: string; now?: Date }
): Promise<{ recorded: string[] }> {
  const now = input.now ?? new Date()
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const approvals: any = container.resolve(ORDER_APPROVAL_MODULE)

    const { data: fulfillments } = await query.graph({
      entity: "fulfillment",
      fields: ["id", "items.line_item_id"],
      filters: { id: input.fulfillment_id },
    })
    const shipped = new Set<string>(
      ((fulfillments || [])[0]?.items || []).map((fi: any) => fi?.line_item_id).filter(Boolean)
    )
    if (!shipped.size) return { recorded: [] }

    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "items.id",
        "items.title",
        "items.metadata",
        "items.quantity",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "fulfillments.items.line_item_id",
        "fulfillments.items.quantity",
      ],
      filters: { id: input.order_id },
    })
    const order = (orders || [])[0]
    // Shipped so far per line, across every live fulfilment of the order.
    const shippedQty = new Map<string, number>()
    for (const f of order?.fulfillments ?? []) {
      if (!f || f.canceled_at) continue
      for (const fi of f.items ?? []) {
        if (!fi?.line_item_id) continue
        shippedQty.set(fi.line_item_id, (shippedQty.get(fi.line_item_id) ?? 0) + Number(fi.quantity ?? 0))
      }
    }
    const items = (order?.items || []).filter((i: any) => shipped.has(i.id))
    const existing = await approvals.listForOrder(input.order_id)
    const lineIds = linesApprovedByFulfilment(
      items.map((i: any) => ({
        id: i.id,
        design_linked: !!i.metadata?.design_id,
        quantity: Number(i.quantity ?? 0),
        shipped_quantity: shippedQty.get(i.id) ?? 0,
      })),
      existing
    )
    if (!lineIds.length) return { recorded: [] }

    // Their open link for a shipped piece dies — and says why, not "a newer
    // request was sent" (there is none).
    const open = existing.filter(
      (a: any) => a.status === "pending" && a.order_line_item_id && lineIds.includes(a.order_line_item_id)
    )
    if (open.length) {
      await approvals.updateOrderApprovals(
        open.map((a: any) => ({
          id: a.id,
          status: "superseded",
          metadata: { ...(a.metadata ?? {}), superseded_by: "fulfillment", fulfillment_id: input.fulfillment_id },
        }))
      )
    }
    // Shipped although they asked for changes: keep that visible.
    const rejected = new Set(
      existing
        .filter((a: any) => a.status === "rejected" && a.order_line_item_id)
        .map((a: any) => a.order_line_item_id)
    )

    const byId = new Map(items.map((i: any) => [i.id, i]))
    await approvals.createOrderApprovals(
      lineIds.map((lineId) => {
        const item: any = byId.get(lineId)
        return {
          order_id: input.order_id,
          order_line_item_id: lineId,
          design_id: item?.metadata?.design_id ?? null,
          item_title: pieceTitle(item?.title) || null,
          // Never emailed: a random hash so the unique column is satisfied
          // and no link can ever open this row.
          token_hash: generateApprovalToken().hash,
          status: "approved",
          photos: [],
          sent_to: null,
          sent_by: "fulfillment",
          decided_at: now,
          decision_reason: null,
          metadata: {
            decided_via: "fulfillment",
            fulfillment_id: input.fulfillment_id,
            ...(rejected.has(lineId) ? { after_rejection: true } : {}),
          },
        }
      })
    )
    logger?.info?.(
      `[order-approval] fulfilment ${input.fulfillment_id} on ${input.order_id}: ` +
        `${lineIds.length} piece(s) marked approved (shipped)` +
        (lineIds.some((id) => rejected.has(id))
          ? ` — ⚠️ ${lineIds.filter((id) => rejected.has(id)).length} after the customer asked for changes`
          : "") +
        (open.length ? `, ${open.length} open link(s) superseded` : "")
    )
    return { recorded: lineIds }
  } catch (e: any) {
    logger?.warn?.(
      `[order-approval] recording approvals for fulfilment ${input.fulfillment_id} failed: ${e?.message ?? e}`
    )
    return { recorded: [] }
  }
}

/**
 * A cancelled fulfilment never shipped, so the approvals recorded for its lines
 * are withdrawn (superseded) — by line, because with a split shipment the
 * approval was recorded by whichever parcel completed the line. The customer
 * links that shipment closed are re-opened (same link, same expiry). Customer
 * answers are never touched. Never throws.
 */
export async function withdrawFulfilmentApprovals(
  container: any,
  input: { order_id: string; fulfillment_id: string }
): Promise<{ withdrawn: string[]; reopened: string[] }> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const approvals: any = container.resolve(ORDER_APPROVAL_MODULE)
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: fulfillments } = await query.graph({
      entity: "fulfillment",
      fields: ["id", "items.line_item_id"],
      filters: { id: input.fulfillment_id },
    })
    const lines = new Set<string>(
      ((fulfillments || [])[0]?.items || []).map((fi: any) => fi?.line_item_id).filter(Boolean)
    )
    const all = await approvals.listForOrder(input.order_id)
    const rows = all.filter(
      (a: any) =>
        a.status === "approved" &&
        a.metadata?.decided_via === "fulfillment" &&
        (a.metadata?.fulfillment_id === input.fulfillment_id ||
          (a.order_line_item_id && lines.has(a.order_line_item_id)))
    )
    if (rows.length) {
      await approvals.updateOrderApprovals(rows.map((a: any) => ({ id: a.id, status: "superseded" })))
    }
    // Re-open the links this shipment closed, unless the piece has another
    // live request or approval by now.
    const withdrawnLines = new Set(rows.map((a: any) => a.order_line_item_id))
    const closed = all.filter(
      (a: any) =>
        a.status === "superseded" &&
        a.metadata?.superseded_by === "fulfillment" &&
        a.metadata?.fulfillment_id === input.fulfillment_id
    )
    const reopen = closed.filter(
      (a: any) =>
        withdrawnLines.has(a.order_line_item_id) &&
        !all.some(
          (b: any) =>
            b.id !== a.id &&
            b.order_line_item_id === a.order_line_item_id &&
            (b.status === "pending" || (b.status === "approved" && b.metadata?.decided_via !== "fulfillment")) &&
            new Date(b.created_at).getTime() > new Date(a.created_at).getTime()
        )
    )
    if (reopen.length) {
      await approvals.updateOrderApprovals(
        reopen.map((a: any) => {
          // Keys set to null, not dropped: a json update may merge, and a
          // dropped key would survive it.
          return {
            id: a.id,
            status: "pending",
            metadata: { ...(a.metadata ?? {}), superseded_by: null, fulfillment_id: null },
          }
        })
      )
    }
    return { withdrawn: rows.map((a: any) => a.id), reopened: reopen.map((a: any) => a.id) }
  } catch (e: any) {
    logger?.warn?.(
      `[order-approval] withdrawing approvals for fulfilment ${input.fulfillment_id} failed: ${e?.message ?? e}`
    )
    return { withdrawn: [], reopened: [] }
  }
}
