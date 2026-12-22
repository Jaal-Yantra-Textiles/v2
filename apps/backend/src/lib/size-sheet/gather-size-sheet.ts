import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { listDesignInventoryWorkflow } from "../../workflows/designs/inventory/list-design-inventory"
import { readRunAllocation } from "../production-run-allocation"
import type { SizeSheetPhoto } from "./render-size-sheet"
import { buildSizeSheetModel, type SizeSheetModel } from "./size-sheet-model"

/**
 * Gather what a size sheet prints. Read-only.
 *
 * A run's sheet is built from the run's own SNAPSHOT of the sizes (what the
 * maker was actually sent) and from the materials issued to that run; only the
 * notes and photos, which the snapshot does not carry, come from the live
 * design.
 */

const DESIGN_FIELDS = [
  "id",
  "name",
  "description",
  "designer_notes",
  "metadata",
  "media_files",
  "thumbnail_url",
  "custom_sizes",
  "colors.name",
  "size_sets.size_label",
  "size_sets.measurements",
]

/** PURE — "2.15 m Handloom Indigo Denim" from a quantity, unit and title. */
export const materialLine = (title: unknown, quantity: unknown, unit: unknown, note?: unknown): string => {
  const name = String(title || "").trim() || "Material"
  const qty = Number(quantity)
  const u = String(unit || "").trim().toLowerCase()
  const short = u === "meter" || u === "metre" || u === "meters" || u === "metres" || u === "m" ? "m" : u
  const amount = Number.isFinite(qty) && qty > 0 ? `${Math.round(qty * 100) / 100}${short ? ` ${short}` : ""} ` : ""
  const tail = String(note || "").trim()
  return `${amount}${name}${tail ? ` (${tail})` : ""}`
}

async function readDesign(container: MedusaContainer, designId: string): Promise<any> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "design", fields: DESIGN_FIELDS, filters: { id: designId } })
  const design = (data || [])[0]
  if (!design) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Design ${designId} was not found`)
  return design
}

async function designMaterials(container: MedusaContainer, designId: string): Promise<string[]> {
  try {
    const { result } = await listDesignInventoryWorkflow(container).run({ input: { design_id: designId } })
    const rows: any[] = (result as any)?.inventory_items || []
    return rows.map((r) =>
      materialLine(
        r?.inventory_item?.title,
        r?.planned_quantity,
        r?.inventory_item?.unit_of_measure || r?.inventory_item?.raw_materials?.unit_of_measure,
        "per piece"
      )
    )
  } catch {
    // The sheet is about measurements; a bill of materials that cannot be read
    // leaves that section off rather than failing the page.
    return []
  }
}

export async function gatherDesignSizeSheet(container: MedusaContainer, designId: string): Promise<SizeSheetModel> {
  const design = await readDesign(container, designId)
  return buildSizeSheetModel({
    design,
    size_sets: design.size_sets,
    custom_sizes: design.custom_sizes,
    colours: design.colors,
    materials: await designMaterials(container, designId),
    reference: `Design ${design.id}`,
  })
}

/**
 * The sheet for one production run. `partnerId`, when given, is the caller:
 * the run must be theirs (as originator or outsourced executor), else it is
 * reported as not found — never as forbidden.
 */
export async function gatherRunSizeSheet(
  container: MedusaContainer,
  runId: string,
  partnerId?: string | null
): Promise<SizeSheetModel> {
  const service: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} was not found`)
  let run: any
  try {
    run = await service.retrieveProductionRun(runId)
  } catch {
    throw notFound()
  }
  if (partnerId && run?.partner_id !== partnerId && run?.sub_partner_id !== partnerId) throw notFound()
  if (!run?.design_id) throw notFound()

  const design = await readDesign(container, run.design_id)
  const snapshot = run.snapshot || {}
  const snapSizes = Array.isArray(snapshot.size_sets) && snapshot.size_sets.length ? snapshot.size_sets : null
  const snapColours = Array.isArray(snapshot.colors) && snapshot.colors.length ? snapshot.colors : null

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let partnerName: string | null = null
  if (run.partner_id) {
    try {
      const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: run.partner_id } })
      partnerName = (data || [])[0]?.name ?? null
    } catch {
      partnerName = null
    }
  }

  const issued = await readRunAllocation(container, runId).catch(() => [])
  const materials = issued.length
    ? issued.map((m) => materialLine(m.inventory_item?.title, m.planned_quantity, "m", "for this run"))
    : await designMaterials(container, run.design_id)

  const qty = Number(run.quantity) || 0
  return buildSizeSheetModel({
    design: { ...design, name: snapshot.design?.name || design.name },
    size_sets: snapSizes || design.size_sets,
    custom_sizes: snapSizes ? null : design.custom_sizes,
    colours: snapColours || design.colors,
    materials,
    planned_output: Array.isArray(run.planned_output) ? run.planned_output : null,
    subtitle: [partnerName, qty ? `${qty} piece${qty === 1 ? "" : "s"}` : null, run.run_type === "sample" ? "sample" : null]
      .filter(Boolean)
      .join(" · "),
    reference: `Run ${run.id} · design ${design.id}`,
  })
}

/** Hosts we fetch photos from: our own media store only. */
const PHOTO_HOST = /(^|\.)jaalyantra\.com$/i
const MAX_PHOTO_BYTES = 1_500_000

/**
 * PURE — the link to fetch a photo at print size. Our media host resizes on
 * the way out (Cloudflare), so a 4 MB phone photo arrives as ~150 KB. Null
 * for anything not on our own host: the server fetches nothing else.
 */
export const printPhotoUrl = (url: string): string | null => {
  try {
    const u = new URL(url)
    if (u.protocol !== "https:" || !PHOTO_HOST.test(u.hostname)) return null
    if (u.pathname.startsWith("/cdn-cgi/")) return u.toString()
    return `${u.origin}/cdn-cgi/image/width=900,quality=75,format=jpeg${u.pathname}`
  } catch {
    return null
  }
}

/** Fetch the sheet's photos. A photo that fails is left out, never fatal. */
export async function fetchSizeSheetPhotos(urls: string[]): Promise<SizeSheetPhoto[]> {
  const out: SizeSheetPhoto[] = []
  for (const url of urls) {
    const target = printPhotoUrl(url)
    if (!target) continue
    try {
      const res = await fetch(target, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) continue
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) continue
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50
      const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8
      if (!isPng && !isJpg) continue
      out.push({ bytes, type: isPng ? "png" : "jpg" })
    } catch {
      continue
    }
  }
  return out
}
