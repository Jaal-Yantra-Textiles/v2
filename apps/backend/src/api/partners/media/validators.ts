import { z } from "@medusajs/framework/zod"

import { isOwnStorageUrl } from "../../../lib/own-storage-url"

/** GET /partners/media — every value narrows the caller's own files. */
export const PartnerMediaListQuery = z.object({
  q: z.string().optional(),
  folder_id: z.string().optional(),
  file_type: z.enum(["image", "video", "audio", "document", "archive", "other"]).optional(),
  created_after: z.string().optional(),
  created_before: z.string().optional(),
  /** `design:<id>` / `production_run:<id>` / `product:<id>` — files attached there. */
  attached_to: z.string().optional(),
  offset: z.coerce.number().int().min(0).optional().default(0),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
})

/**
 * POST /partners/media — file a finished upload into the library. Upload the
 * bytes first with /partners/medias/uploads/{initiate,parts,complete}, then
 * send the returned location here.
 */
export const PartnerMediaCreate = z.object({
  // 🔴 Only a file in our own storage (#3131): this URL lands on designs and
  // product images. `javascript:`, `data:`, paths and other sites are refused.
  url: z
    .string()
    .min(1)
    .refine((u) => isOwnStorageUrl(u), "url must be the address our upload routes returned (a file in our storage)"),
  name: z.string().min(1),
  mime_type: z.string().min(1),
  size: z.coerce.number().int().min(0),
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  alt_text: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  folder_id: z.string().nullable().optional(),
  width: z.coerce.number().int().positive().nullable().optional(),
  height: z.coerce.number().int().positive().nullable().optional(),
})
export type PartnerMediaCreate = z.infer<typeof PartnerMediaCreate>

export const PartnerMediaUpdate = z
  .object({
    title: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    alt_text: z.string().nullable().optional(),
    caption: z.string().nullable().optional(),
    tags: z.array(z.string()).optional(),
  })
  .strict()
export type PartnerMediaUpdate = z.infer<typeof PartnerMediaUpdate>

export const PartnerMediaMove = z.object({ folder_id: z.string().nullable() })

export const PartnerMediaAttach = z.object({
  target_type: z.enum(["design", "production_run", "product"]),
  target_id: z.string().min(1),
  store_id: z.string().optional(),
  is_thumbnail: z.boolean().optional().default(false),
})
export type PartnerMediaAttach = z.infer<typeof PartnerMediaAttach>

export const PartnerMediaDetach = z.object({
  target_type: z.enum(["design", "production_run", "product"]),
  target_id: z.string().min(1),
})

export const PartnerMediaFolderCreate = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().nullable().optional(),
  parent_folder_id: z.string().nullable().optional(),
})
export const PartnerMediaFolderUpdate = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().nullable().optional(),
    /** Move into another of the partner's folders; null = top level. */
    parent_folder_id: z.string().min(1).nullable().optional(),
  })
  .strict()
