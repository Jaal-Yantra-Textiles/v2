import { DESIGN_MODULE } from "../modules/designs"
import { PARTNER_MODULE } from "../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"

const DEFAULT_ADMIN_BASE_URL = "https://v3.jaalyantra.com"

/** Deep link to the admin production-run page (`/app/production-runs/:id`). */
export function adminProductionRunUrl(
  runId: string,
  env: Record<string, string | undefined> = process.env
): string {
  const base = (
    env.ADMIN_BASE_URL ||
    env.MEDUSA_ADMIN_BACKEND_URL ||
    env.BACKEND_URL ||
    DEFAULT_ADMIN_BASE_URL
  ).replace(/\/+$/, "")
  return `${base}/app/production-runs/${runId}`
}

export type RunNoticeContext = {
  runId: string
  designName: string | null
  partnerName: string | null
  quantity: number | null
  url: string
  /** "Indigo robe (2 pcs) with Sharlho", or the run id when nothing resolves. */
  label: string
}

/**
 * Who and what a production-run notice is about, in words (2026-12-19).
 *
 * The admin feed used to say "Partner marked production run prod_run_01M95…
 * as finished": no partner, no design, no way to open it. The bell drawer
 * renders plain text, so the notice carries the names in its sentence and the
 * run's admin address on its own line, plus `url` / ids in data for anything
 * that can render a link (Settings → Notifications).
 *
 * Best-effort: any lookup that fails leaves that part out. A notice must never
 * be lost because a name could not be read.
 */
export async function resolveRunNoticeContext(
  container: { resolve: (key: string) => any },
  runId: string,
  hint: { design_id?: string | null; partner_id?: string | null } = {}
): Promise<RunNoticeContext> {
  const safe = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn()
    } catch {
      return null
    }
  }

  const run: any = await safe(() =>
    container.resolve(PRODUCTION_RUNS_MODULE).retrieveProductionRun(runId)
  )

  const designId = run?.design_id ?? hint.design_id ?? null
  const partnerId = run?.partner_id ?? hint.partner_id ?? null

  const [design, partner] = await Promise.all([
    designId
      ? safe(() =>
          container.resolve(DESIGN_MODULE).retrieveDesign(designId, { select: ["id", "name"] })
        )
      : null,
    partnerId
      ? safe(() =>
          container.resolve(PARTNER_MODULE).retrievePartner(partnerId, { select: ["id", "name"] })
        )
      : null,
  ])

  const designName = (design as any)?.name?.trim() || null
  const partnerName = (partner as any)?.name?.trim() || null
  const quantity = typeof run?.quantity === "number" ? run.quantity : null

  const what = designName ?? `Run ${runId}`
  const qty = quantity != null ? ` (${quantity} pcs)` : ""
  const who = partnerName ? ` with ${partnerName}` : ""

  return {
    runId,
    designName,
    partnerName,
    quantity,
    url: adminProductionRunUrl(runId),
    label: `${what}${qty}${who}`,
  }
}

/** A partner's display name, or null. Never throws. */
export async function partnerNameOf(
  container: { resolve: (key: string) => any },
  partnerId: string
): Promise<string | null> {
  try {
    const p = await container
      .resolve(PARTNER_MODULE)
      .retrievePartner(partnerId, { select: ["id", "name"] })
    return p?.name?.trim() || null
  } catch {
    return null
  }
}

/** The feed `data` for a run notice: text plus the link and ids. */
export function runNoticeData(ctx: RunNoticeContext, title: string, sentence: string) {
  return {
    title,
    description: `${sentence}\nOpen: ${ctx.url}`,
    url: ctx.url,
    metadata: {
      kind: "production_run",
      production_run_id: ctx.runId,
      href: `/production-runs/${ctx.runId}`,
    },
  }
}
