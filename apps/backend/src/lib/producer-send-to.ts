import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { planSendToWrite, runSendToTarget, sendToSetBy } from "../workflows/production-runs/lib/run-send-to"
import { partnerOwnLocations } from "./producer-run-access"

/**
 * The producer says where the maker sends the finished pieces: one of their
 * own warehouses, or nowhere yet. A place JYT set is JYT's to change (founder,
 * 2026-12-29), even when it is the producer's own warehouse. Used by the portal
 * route and the link a dedicated store calls. `run` is already known to be
 * this producer's.
 */
export const SEND_TO_SET_BY_JYT = "JYT set where these pieces go. Ask JYT to change it."

export async function setProducerSendTo(container: any, run: any, producerId: string, locationId: string | null) {
  if (run.status === "cancelled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This job is cancelled.")
  }
  const mine = await partnerOwnLocations(container, producerId)
  if (
    sendToSetBy(
      run,
      mine.map((l) => l.id)
    ) === "jyt"
  ) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, SEND_TO_SET_BY_JYT)
  }
  if (locationId && !mine.some((l) => l.id === locationId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose one of your own warehouses.")
  }
  const columns = {
    ...planSendToWrite(locationId ? { kind: "location", location_id: locationId } : { kind: null }, run),
    send_to_set_by: locationId ? ("producer" as const) : null,
  }
  // Choosing the place that was filled in for them makes it their own choice.
  const changed =
    JSON.stringify(runSendToTarget(run)) !== JSON.stringify(runSendToTarget(columns)) ||
    (run.send_to_set_by === "default" && !!locationId)
  if (changed) {
    // Only over what was just read: JYT may set a place at the same moment, and theirs stands.
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const done = await pg.raw(
      `update production_runs
          set send_to_kind = ?::text, send_to_location_id = ?::text, send_to_order_id = null, send_to_set_by = ?::text, updated_at = now()
        where id = ? and deleted_at is null
          and send_to_set_by is not distinct from ?::text
          and send_to_kind is not distinct from ?::text
          and send_to_location_id is not distinct from ?::text
        returning id`,
      [
        columns.send_to_kind,
        columns.send_to_location_id,
        columns.send_to_set_by,
        run.id,
        run.send_to_set_by ?? null,
        run.send_to_kind ?? null,
        run.send_to_location_id ?? null,
      ]
    )
    if (!(done?.rows ?? []).length) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "Someone changed where these pieces go just now. Reload and look again."
      )
    }
  }
  return { run: { ...run, ...columns }, mine, changed }
}
