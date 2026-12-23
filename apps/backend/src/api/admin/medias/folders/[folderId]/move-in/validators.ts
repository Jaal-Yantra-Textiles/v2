import { z } from "@medusajs/framework/zod"

/** Move media files into the folder in the path. */
export const AdminMoveMediaIntoFolderSchema = z.object({
  media_ids: z.array(z.string().min(1)).min(1).max(500),
  /** When given, every id must be in this folder now, or nothing moves. */
  from_folder_id: z.string().min(1).optional(),
  /** True: say what would move and write nothing. */
  preview: z.boolean().optional(),
})
export type AdminMoveMediaIntoFolderReq = z.infer<typeof AdminMoveMediaIntoFolderSchema>
