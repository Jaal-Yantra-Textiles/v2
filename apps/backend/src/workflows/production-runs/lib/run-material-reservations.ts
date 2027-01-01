// A run's issued materials are SET ASIDE at the location they were issued to.
//
// The allocation (production_run ↔ inventory_item link) says "this run gets 5
// linen scarves at Bharani". Until now nothing on the stock side said so: Bharani
// showed 10 scarves, all 10 available, while 5 were already promised to a
// painting run. Stock only moved when the consumption was committed at the end.
//
// These rules decide the reservations that make the promise visible:
// stocked 10, reserved 5, available 5. They are pure so the cases where they
// must NOT hold anything can be exercised directly.

/** Reservations this feature owns carry this in `metadata.source`. */
export const RUN_MATERIAL_SOURCE = "run_material"

/**
 * `external_id` of a run-material reservation. Its own namespace, and NOT
 * `metadata.production_run_id` on purpose: a goods-transfer receipt repoints
 * every reservation carrying that key (see `selectRunReservations`), and a
 * finished-goods move must never drag the raw material set aside for the run.
 */
export const runMaterialExternalId = (runId: string) => `run_material:${runId}`

/**
 * Statuses in which the run's material is promised and not yet used.
 *
 * Not draft/pending_review (nothing agreed yet), not completed (the work is
 * done; whatever was not consumed is free again), not cancelled.
 * awaiting_reassignment holds: the work still has to be done by someone.
 */
export const HOLDING_STATUSES = new Set([
  "approved",
  "sent_to_partner",
  "in_progress",
  "awaiting_reassignment",
])

export const materialKey = (inventoryItemId: string, locationId: string) =>
  `${inventoryItemId}@${locationId}`

const splitKey = (key: string): [string, string] => {
  const at = key.indexOf("@")
  return [key.slice(0, at), key.slice(at + 1)]
}

export type AllocationRowInput = {
  inventory_item_id: string
  planned_quantity: number | null
  location_id: string | null
}

export type ExistingReservation = {
  id: string
  inventory_item_id: string
  location_id: string
  quantity: number
}

export type ReservationPlan = {
  create: Array<{ inventory_item_id: string; location_id: string; quantity: number }>
  update: Array<{ id: string; quantity: number; was: number }>
  remove: Array<{ id: string; quantity: number; reason: string }>
  /** Asked for more than the location holds free; held what there was. */
  short: Array<{
    inventory_item_id: string
    location_id: string
    planned: number
    held: number
  }>
  /** Allocation rows that cannot be held, and why (no location, no quantity). */
  skipped: Array<{ inventory_item_id: string; reason: string }>
}

/**
 * Decide the reservations a run should hold.
 *
 * - Only while the run is in a HOLDING status.
 * - Only allocation rows that say WHERE and HOW MUCH. A row with no location
 *   names an item but not a shelf; a null quantity is "amount not agreed".
 *   Neither can be set aside, and guessing would hide real stock.
 * - Released for a row once consumption for it has been APPLIED to stock at
 *   that location. Using the material is what ends the promise; keeping the
 *   hold after the stock came off would count the same scarves twice.
 * - Capped at what the location has free. Medusa refuses a reservation larger
 *   than the available quantity, and an over-allocation is a fact to report,
 *   not a reason to hold nothing.
 *
 * `availableByKey` is the level's available quantity INCLUDING this run's own
 * existing hold (i.e. stocked − reserved + ours), so resizing our own
 * reservation is never blocked by itself.
 */
export const planRunMaterialReservations = (input: {
  status: string | null | undefined
  allocation: AllocationRowInput[]
  existing: ExistingReservation[]
  appliedKeys: ReadonlySet<string>
  availableByKey: Record<string, number>
  /**
   * Material ON LOAN to this run that has been counted in and not yet used,
   * per `item@location` (see `loanHoldsByKey`). Already net of use, so it is
   * NOT cut off by `appliedKeys` the way an allocation row is.
   */
  loanHoldsByKey?: Record<string, number>
}): ReservationPlan => {
  const plan: ReservationPlan = {
    create: [],
    update: [],
    remove: [],
    short: [],
    skipped: [],
  }

  const holding = HOLDING_STATUSES.has(String(input.status ?? ""))
  const desired = new Map<
    string,
    { inventory_item_id: string; location_id: string; quantity: number }
  >()

  if (holding) {
    for (const row of input.allocation) {
      if (!row.location_id) {
        plan.skipped.push({
          inventory_item_id: row.inventory_item_id,
          reason: "no location on the allocation",
        })
        continue
      }
      const qty = Number(row.planned_quantity)
      if (row.planned_quantity === null || !Number.isFinite(qty) || qty <= 0) {
        plan.skipped.push({
          inventory_item_id: row.inventory_item_id,
          reason: "no planned quantity",
        })
        continue
      }
      const key = materialKey(row.inventory_item_id, row.location_id)
      if (input.appliedKeys.has(key)) {
        continue
      }
      desired.set(key, {
        inventory_item_id: row.inventory_item_id,
        location_id: row.location_id,
        quantity: qty,
      })
    }

    // A loan and an allocation for the same shelf describe the same scarves
    // (the plan, and the supply that meets it), so the larger one wins rather
    // than the two being added.
    for (const [key, left] of Object.entries(input.loanHoldsByKey ?? {})) {
      if (!(left > 0)) continue
      const [itemId, locationId] = splitKey(key)
      const was = desired.get(key)
      if (!was || was.quantity < left) {
        desired.set(key, { inventory_item_id: itemId, location_id: locationId, quantity: left })
      }
    }
  }

  const releaseReason = !holding
    ? `run is ${input.status ?? "unknown"}`
    : "no longer allocated, or already used"

  // One reservation per key. Extras (a double-delivered event racing) go.
  const kept = new Map<string, ExistingReservation>()
  for (const r of input.existing) {
    const key = materialKey(r.inventory_item_id, r.location_id)
    if (!desired.has(key)) {
      plan.remove.push({ id: r.id, quantity: r.quantity, reason: releaseReason })
      continue
    }
    if (kept.has(key)) {
      plan.remove.push({ id: r.id, quantity: r.quantity, reason: "duplicate hold" })
      continue
    }
    kept.set(key, r)
  }

  for (const [key, want] of desired) {
    const mine = kept.get(key)
    const free = Math.max(0, Number(input.availableByKey[key] ?? 0))
    const held = Math.min(want.quantity, free)

    if (held < want.quantity) {
      plan.short.push({
        inventory_item_id: want.inventory_item_id,
        location_id: want.location_id,
        planned: want.quantity,
        held,
      })
    }

    if (mine) {
      if (held <= 0) {
        plan.remove.push({ id: mine.id, quantity: mine.quantity, reason: "nothing free to hold" })
      } else if (held !== Number(mine.quantity)) {
        plan.update.push({ id: mine.id, quantity: held, was: Number(mine.quantity) })
      }
    } else if (held > 0) {
      plan.create.push({
        inventory_item_id: want.inventory_item_id,
        location_id: want.location_id,
        quantity: held,
      })
    }
  }

  return plan
}

export const describeReservationPlan = (plan: ReservationPlan): string => {
  const parts: string[] = []
  const held =
    plan.create.reduce((s, c) => s + c.quantity, 0) +
    plan.update.reduce((s, u) => s + u.quantity, 0)
  if (plan.create.length || plan.update.length) {
    parts.push(`set aside ${held} (${plan.create.length} new, ${plan.update.length} resized)`)
  }
  if (plan.remove.length) {
    parts.push(
      `released ${plan.remove.reduce((s, r) => s + r.quantity, 0)} (${plan.remove
        .map((r) => r.reason)
        .filter((v, i, a) => a.indexOf(v) === i)
        .join("; ")})`
    )
  }
  if (plan.short.length) {
    parts.push(
      `short: ${plan.short
        .map((s) => `${s.inventory_item_id} wanted ${s.planned}, held ${s.held}`)
        .join(", ")}`
    )
  }
  return parts.join(". ") || "no change"
}
