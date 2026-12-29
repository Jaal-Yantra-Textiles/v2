import { z } from "@medusajs/framework/zod"

import { WORK_MESSAGE_ABOUT } from "../../../lib/work-messages"

const text = z.string().min(1).max(5000)
const request_key = z.string().trim().min(8).max(100).optional()
const about = {
  about_type: z.enum(WORK_MESSAGE_ABOUT),
  about_id: z.string().trim().min(1).max(100),
  maker_id: z.string().trim().min(1).max(100).optional(),
}

export const WorkMessageSchema = z
  .object({ ...about, kind: z.enum(["message", "reminder"]).default("message"), text, request_key })
  .strict()
export type WorkMessageReq = z.infer<typeof WorkMessageSchema>

export const WorkMessageReplySchema = z.object({ text, request_key }).strict()
export type WorkMessageReplyReq = z.infer<typeof WorkMessageReplySchema>

export const WorkMessagesQuerySchema = z.object(about)
