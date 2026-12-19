import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"

/**
 * #2935 — the earlier stage a staged estimate request waits on.
 *
 * `null` when the request stands alone. Otherwise the earlier request and, if
 * its accepted estimate has become a job, that maker's run — the run this
 * stage's maker waits on.
 */
export type EarlierStage = {
  inquiry_id: string
  maker_run_id: string | null
  maker_id: string | null
}

export async function findEarlierStage(container: any, inquiryId: string): Promise<EarlierStage | null> {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry]: any[] = await service.listDesignInquiries({ id: inquiryId }, { take: 1 })
  const afterId: string | null = inquiry?.after_inquiry_id ?? null
  if (!afterId) return null
  const responses: any[] = await service.listDesignInquiryResponses({ inquiry_id: afterId })
  const accepted = responses.find((r) => r.accepted_at)
  return {
    inquiry_id: afterId,
    maker_run_id: accepted?.production_run_id ?? null,
    maker_id: accepted?.partner_id ?? null,
  }
}

/** PURE: why a later stage cannot be accepted yet, or null when it can. */
export function whyEarlierStageBlocksAccept(earlier: EarlierStage | null): string | null {
  if (!earlier) return null
  if (!earlier.maker_run_id) {
    return "This stage comes after another one. Accept and pay for the earlier stage first, so this maker's job can wait for those pieces."
  }
  return null
}
