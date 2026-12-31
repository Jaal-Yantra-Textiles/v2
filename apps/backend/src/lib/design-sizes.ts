import { MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../modules/designs"
import { type DesignSizeLike, givenMeasurements, sizeKey } from "../modules/design_inquiry/lib/request-details"

/** How a size set says its measurements are in centimetres. */
const UNIT_KEY = "measurement_unit"

const unitOf = (v: unknown): "cm" | "in" | null => (v === "cm" || v === "in" ? v : null)

/** The design's sizes: its size sets, else the older map of sizes. Never both (they are the same sizes twice). */
export async function readDesignSizes(container: any, designId: string): Promise<DesignSizeLike[]> {
  const service: any = container.resolve(DESIGN_MODULE)
  const [design, sets] = await Promise.all([
    service.retrieveDesign(designId, { select: ["id", "custom_sizes", "metadata"] }),
    service.listDesignSizeSets({ design_id: designId }, { take: null, order: { created_at: "ASC", id: "ASC" } }),
  ])
  const own = unitOf(design.metadata?.[UNIT_KEY])
  if (sets.length) {
    return (sets as any[]).map((s) => ({
      label: s.size_label,
      measurements: givenMeasurements(s.measurements),
      unit: unitOf(s.metadata?.[UNIT_KEY]) ?? own,
    }))
  }
  return Object.entries((design.custom_sizes ?? {}) as Record<string, unknown>).map(([label, m]) => ({
    label,
    measurements: givenMeasurements(m),
    unit: own,
  }))
}

/**
 * Add ONE size to a design, or give the measurements of a size that has none.
 * Nothing already there is replaced: measurements that exist are changed where
 * the design's sizes are edited, not here.
 */
export async function addDesignSize(
  container: any,
  input: { design_id: string; label: string; measurements?: Record<string, number> | null }
): Promise<DesignSizeLike[]> {
  const service: any = container.resolve(DESIGN_MODULE)
  const label = input.label.trim()
  const measurements = givenMeasurements(input.measurements)
  await (container.resolve(Modules.LOCKING) as any).execute(
    [`design-sizes:${input.design_id}`],
    async () => {
      const [design, sets] = await Promise.all([
        service.retrieveDesign(input.design_id, { select: ["id", "custom_sizes"] }),
        service.listDesignSizeSets({ design_id: input.design_id }, { take: null }),
      ])
      let have = sets as any[]
      const older = Object.entries((design.custom_sizes ?? {}) as Record<string, unknown>)
      if (!have.length && older.length) {
        // The first size set hides the older map from every screen: bring its sizes along, as they are.
        const moved = await service.createDesignSizeSets(
          older.map(([size_label, m]) => ({ design_id: input.design_id, size_label, measurements: m ?? null }))
        )
        have = [moved].flat()
      }
      const same = have.find((s) => sizeKey(String(s.size_label)) === sizeKey(label))
      if (!same) {
        await service.createDesignSizeSets({
          design_id: input.design_id,
          size_label: label,
          measurements: measurements ?? {},
          metadata: { [UNIT_KEY]: "cm" },
        })
        return
      }
      if (!measurements) return
      if (givenMeasurements(same.measurements)) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `${same.size_label} already has measurements on this design. Change them where you edit the design's sizes`
        )
      }
      await service.updateDesignSizeSets({
        id: same.id,
        measurements,
        metadata: { ...(same.metadata ?? {}), [UNIT_KEY]: "cm" },
      })
    },
    { timeout: 10 }
  )
  return readDesignSizes(container, input.design_id)
}

/**
 * The sizes a maker was asked for, as their job's planned pieces. Null when it
 * cannot be said for sure (a size since taken off the design, another number of
 * pieces): the maker then says it when they finish, and a paid job never fails
 * to start over it.
 */
export async function plannedSizes(
  container: any,
  input: { design_id: string; sizes: { label: string; pieces: number }[] | null | undefined; quantity: number }
): Promise<{ size_label: string; color: null; quantity: number }[] | null> {
  if (!input.sizes?.length || input.sizes.reduce((n, s) => n + s.pieces, 0) !== input.quantity) return null
  try {
    const sets: any[] = await container.resolve(DESIGN_MODULE).listDesignSizeSets({ design_id: input.design_id }, { take: null })
    const now = new Set(sets.map((s) => String(s.size_label).trim()))
    if (input.sizes.some((s) => !now.has(s.label.trim()))) return null
    return input.sizes.map((s) => ({ size_label: s.label.trim(), color: null, quantity: s.pieces }))
  } catch {
    return null
  }
}
