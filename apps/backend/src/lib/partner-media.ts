/**
 * Partner media library (#3062 slice 5) — the admin media API, scoped to one
 * partner. Shared JYT: every read and write is filtered by the caller's
 * partner id. A dedicated store runs the same routes on its own server, where
 * the store's partner is the only owner.
 *
 * Ownership is the typed `partner_id` column on `media_file` / `folder`
 * (never metadata). A row without the caller's id answers 404 — the same as a
 * row that does not exist, so nothing leaks about other partners' files.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { MEDIA_MODULE } from "../modules/media"
import { DESIGN_MODULE } from "../modules/designs"
import designPartnersLink from "../links/design-partners-link"
import { assertStoreOwnsProduct, getPartnerFromAuthContext, validatePartnerStoreAccess } from "../api/partners/helpers"
import { retrieveRunForMakerOrProducer } from "./producer-run-access"

export const MEDIA_FILE_TYPES = ["image", "video", "audio", "document", "archive", "other"] as const
export type MediaFileType = (typeof MEDIA_FILE_TYPES)[number]
export type AttachTargetType = "design" | "production_run" | "product"

export type PartnerMediaListQuery = {
  q?: string
  folder_id?: string | null
  file_type?: string
  created_after?: string
  created_before?: string
}

/**
 * PURE — the module filter for a partner's media list. `partner_id` is
 * ALWAYS the caller's: a query value can narrow the list, never widen it to
 * another partner's or JYT's files. `folder_id: "root"` = files in no folder.
 */
export function partnerMediaFilters(partnerId: string, query: PartnerMediaListQuery = {}) {
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }
  const filters: Record<string, any> = {}
  if (query.folder_id === "root") filters.folder_id = null
  else if (query.folder_id) filters.folder_id = query.folder_id
  if (query.file_type && (MEDIA_FILE_TYPES as readonly string[]).includes(query.file_type)) {
    filters.file_type = query.file_type
  }
  const created: Record<string, Date> = {}
  const after = query.created_after ? new Date(query.created_after) : null
  const before = query.created_before ? new Date(query.created_before) : null
  if (after && !isNaN(after.getTime())) created.$gte = after
  if (before && !isNaN(before.getTime())) created.$lte = before
  if (Object.keys(created).length) filters.created_at = created
  const q = String(query.q ?? "").trim()
  if (q) {
    filters.$or = [
      { file_name: { $ilike: `%${q}%` } },
      { original_name: { $ilike: `%${q}%` } },
      { title: { $ilike: `%${q}%` } },
    ]
  }
  // Last, so nothing above can overwrite it.
  filters.partner_id = partnerId
  return filters
}

/** PURE — a file type from a MIME type, as the admin upload flow files it. */
export function fileTypeFromMime(mime: string): MediaFileType {
  const m = String(mime || "").toLowerCase()
  if (m.startsWith("image/")) return "image"
  if (m.startsWith("video/")) return "video"
  if (m.startsWith("audio/")) return "audio"
  if (/zip|tar|rar|7z|gzip/.test(m)) return "archive"
  if (/pdf|msword|officedocument|text\/|spreadsheet|presentation/.test(m)) return "document"
  return "other"
}

/** PURE — a folder slug unique across partners (the column is globally unique). */
export function partnerFolderSlug(partnerId: string, name: string, rand: string) {
  const base = String(name || "folder")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "folder"
  return `p-${partnerId.slice(-8).toLowerCase()}-${base}-${rand}`
}

export async function retrieveOwnMediaFile(container: any, partnerId: string, id: string) {
  const svc: any = container.resolve(MEDIA_MODULE)
  const [file] = await svc.listMediaFiles({ id, partner_id: partnerId }, { take: 1 })
  if (!file) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Media file not found")
  return file
}

export async function retrieveOwnFolder(container: any, partnerId: string, id: string) {
  const svc: any = container.resolve(MEDIA_MODULE)
  const [folder] = await svc.listFolders({ id, partner_id: partnerId }, { take: 1 })
  if (!folder) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Folder not found")
  return folder
}

export async function liveAttachments(container: any, partnerId: string, mediaFileId: string) {
  const svc: any = container.resolve(MEDIA_MODULE)
  return svc.listMediaAttachments({ media_file_id: mediaFileId, partner_id: partnerId })
}

export type AttachTargetInput = {
  target_type: AttachTargetType
  target_id: string
  /** Products only: the partner's store the product is sold in. */
  store_id?: string
}

/**
 * The record a file is attached to, after proving the partner may change it.
 * Design: the owner, or a partner the design is assigned to (as the existing
 * design attach route allows). Run: the run's maker or the producer who
 * hired them, while open.
 * Product: a product sold in that partner's store.
 */
export async function assertAttachTarget(
  container: any,
  partnerId: string,
  authContext: any,
  target: AttachTargetInput
): Promise<{ design_id?: string; product_id?: string }> {
  if (target.target_type === "design") {
    await assertPartnerMayEditDesign(container, partnerId, target.target_id)
    return { design_id: target.target_id }
  }
  if (target.target_type === "production_run") {
    // The run's maker, or the producer who hired them (founder 2026-12-28).
    const run: any = await retrieveRunForMakerOrProducer(container, target.target_id, partnerId).catch(() => null)
    if (!run) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Production run not found")
    }
    if (["completed", "cancelled"].includes(String(run.status))) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Cannot attach media to a ${run.status} production run`)
    }
    if (!run.design_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Production run has no design linked")
    }
    return { design_id: run.design_id }
  }
  if (target.target_type === "product") {
    if (!target.store_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "store_id is required to attach to a product")
    }
    const { store } = await validatePartnerStoreAccess(authContext, target.store_id, container)
    await assertStoreOwnsProduct(store, target.target_id, container)
    return { product_id: target.target_id }
  }
  throw new MedusaError(MedusaError.Types.INVALID_DATA, "target_type must be design, production_run or product")
}

/** The design's owner, or a partner it is assigned to. A missing design is false. */
export async function partnerMayEditDesign(container: any, partnerId: string, designId: string): Promise<boolean> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "design",
    filters: { id: designId },
    fields: ["id", "owner_partner_id"],
  })
  const design = data?.[0]
  if (!design) return false
  if (design.owner_partner_id === partnerId) return true
  const { data: links } = await query.graph({
    entity: designPartnersLink.entryPoint,
    fields: ["design_id", "partner_id"],
    filters: { design_id: designId, partner_id: partnerId },
    pagination: { skip: 0, take: 1 },
  })
  return !!links?.length
}

async function assertPartnerMayEditDesign(container: any, partnerId: string, designId: string) {
  if (!(await partnerMayEditDesign(container, partnerId, designId))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Design not found")
  }
}

type FolderRow = { id: string; name: string; path: string; level?: number | null; parent_folder_id?: string | null }

/** PURE — a folder's place in the tree, from its name and its parent. */
export function folderPlace(name: string, parent: Pick<FolderRow, "path" | "level"> | null) {
  const segment = name.trim().replace(/\//g, "-")
  return {
    path: `${parent?.path && parent.path !== "/" ? parent.path : ""}/${segment}`,
    level: parent ? Number(parent.level ?? 0) + 1 : 0,
  }
}

/**
 * PURE — the rows to write when a folder is renamed or moved: the folder, and
 * every folder inside it, whose paths start with this one's. `folders` is the
 * partner's whole tree, so a parent that is not theirs is simply not found.
 */
export function planFolderChange(
  folders: FolderRow[],
  folderId: string,
  change: { name?: string; parent_folder_id?: string | null }
): Array<{ id: string; path: string; level: number; name?: string; parent_folder_id?: string | null }> {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const folder = byId.get(folderId)
  if (!folder) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Folder not found")

  const name = change.name?.trim() || folder.name
  const parentId = change.parent_folder_id === undefined ? folder.parent_folder_id ?? null : change.parent_folder_id
  const parent = parentId ? byId.get(parentId) : null
  if (change.parent_folder_id && !parent) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Folder not found")

  const place = folderPlace(name, parent ?? null)
  const writes: ReturnType<typeof planFolderChange> = [{ id: folder.id, name, parent_folder_id: parentId, ...place }]
  const seen = new Set([folder.id])
  for (let i = 0; i < writes.length; i++) {
    for (const child of folders.filter((f) => f.parent_folder_id === writes[i].id && !seen.has(f.id))) {
      seen.add(child.id)
      writes.push({ id: child.id, ...folderPlace(child.name, writes[i]) })
    }
  }
  if (parentId && seen.has(parentId)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A folder cannot be moved into itself.")
  }
  return writes
}

// ── Target writers (used by the attach/detach workflow steps) ───────────────

type DesignMedia = { id?: string; url: string; isThumbnail?: boolean }

export async function addUrlToDesign(container: any, designId: string, url: string, mediaId: string, isThumbnail: boolean) {
  const svc: any = container.resolve(DESIGN_MODULE)
  const design = await svc.retrieveDesign(designId)
  const existing: DesignMedia[] = Array.isArray(design.media_files) ? design.media_files : []
  if (existing.some((m) => m?.url === url)) return { added: false, previous_thumbnail: design.thumbnail_url ?? null }
  const next = [...existing.map((m) => (isThumbnail ? { ...m, isThumbnail: false } : m)), { id: mediaId, url, isThumbnail }]
  await svc.updateDesigns({ id: designId, media_files: next, ...(isThumbnail ? { thumbnail_url: url } : {}) })
  return { added: true, previous_thumbnail: design.thumbnail_url ?? null }
}

export async function removeUrlFromDesign(container: any, designId: string, url: string, restoreThumbnail?: string | null) {
  const svc: any = container.resolve(DESIGN_MODULE)
  const design = await svc.retrieveDesign(designId)
  const existing: DesignMedia[] = Array.isArray(design.media_files) ? design.media_files : []
  const next = existing.filter((m) => m?.url !== url)
  const patch: Record<string, any> = { id: designId, media_files: next }
  if (design.thumbnail_url === url) patch.thumbnail_url = restoreThumbnail ?? null
  await svc.updateDesigns(patch)
}

export async function addUrlToProduct(container: any, productId: string, url: string, isThumbnail: boolean) {
  const svc: any = container.resolve(Modules.PRODUCT)
  const product = await svc.retrieveProduct(productId, { relations: ["images"] })
  const images = (product.images ?? []) as Array<{ id: string; url: string }>
  if (images.some((i) => i.url === url)) return { added: false, previous_thumbnail: product.thumbnail ?? null }
  await svc.updateProducts(productId, {
    images: [...images.map((i) => ({ id: i.id, url: i.url })), { url }],
    ...(isThumbnail ? { thumbnail: url } : {}),
  })
  return { added: true, previous_thumbnail: product.thumbnail ?? null }
}

export async function removeUrlFromProduct(container: any, productId: string, url: string, restoreThumbnail?: string | null) {
  const svc: any = container.resolve(Modules.PRODUCT)
  const product = await svc.retrieveProduct(productId, { relations: ["images"] })
  const images = (product.images ?? []) as Array<{ id: string; url: string }>
  const patch: Record<string, any> = { images: images.filter((i) => i.url !== url).map((i) => ({ id: i.id, url: i.url })) }
  if (product.thumbnail === url) patch.thumbnail = restoreThumbnail ?? null
  await svc.updateProducts(productId, patch)
}

/** The public URL of a library file (admin stores the provider URL in file_path). */
export function mediaUrl(file: { file_path?: string | null }) {
  return String(file?.file_path || "")
}

/** The calling partner, or 401. */
export async function requireMediaPartner(req: any): Promise<{ id: string }> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner?.id) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  return partner
}

/** PURE — `design:<id>` → { target_type, target_id }; null when malformed. */
export function parseAttachedTo(value?: string | null): { target_type: AttachTargetType; target_id: string } | null {
  const m = /^(design|production_run|product):(.+)$/.exec(String(value ?? "").trim())
  return m ? { target_type: m[1] as AttachTargetType, target_id: m[2] } : null
}
