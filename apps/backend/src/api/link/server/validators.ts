import { z } from "@medusajs/framework/zod"

import { COMMIT_PATTERN } from "../../../lib/build-info"
import { SYNC_PARTS } from "../../../lib/jyt-link-server"

const result = z.enum(["ok", "failed"])

/** What a dedicated server says about itself. Strict: nothing else is kept or passed on. */
export const LinkServerReportSchema = z
  .object({
    commit: z.string().regex(COMMIT_PATTERN).nullable(),
    built_at: z.string().datetime().nullable(),
    link_version: z.number().int().min(1).max(1000),
    sync: z.object(Object.fromEntries(SYNC_PARTS.map((p) => [p, result.optional()]))).strict(),
    maker_products: z.number().int().min(0).max(1_000_000).nullable(),
  })
  .strict()
