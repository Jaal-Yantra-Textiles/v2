import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deletePriceListsWorkflow } from "@medusajs/medusa/core-flows"

import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * Data Plumbing — remove the price lists a removed store left behind.
 *
 * A price list belongs to a store only through the store↔price_list link
 * (`src/links/store-price-list.ts`). Removing a partner store does not cover
 * its price lists, so they stay `active` with nobody able to see or edit them.
 * On production 2026-12-26 one removed store had left 7,383 of them, none
 * holding a price.
 *
 * ## What it selects
 *
 * A price list that is not deleted, has a link row to a store that IS removed,
 * and has no link row to any store that still exists.
 *
 * 🔴 The link row of a removed store is itself soft-deleted, so link rows are
 * read INCLUDING deleted ones. `query.graph` hides exactly those rows, which is
 * why this reads the link table with SQL.
 *
 * ## What it never touches
 *
 * - A price list with no store link row at all (the platform's own lists).
 * - A price list with a link row, current or removed, to a store that still
 *   exists. A removed link to a live store is ambiguous, so it is left alone.
 *
 * ## How it removes
 *
 * Through Medusa's own `deletePriceListsWorkflow`, 200 lists at a time, one
 * batch after another. That soft-deletes the list with its prices and rules,
 * removes its links and emits the deleted event. A batch that throws stops the
 * run; what is left is reported.
 *
 * Idempotent: a removed list is no longer selected, so a second run simply
 * continues with what is left.
 */
export const JOB_ID = "remove-price-lists-of-removed-stores"

export const BATCH_SIZE = 200

/**
 * One row per price list. `distinct on` keeps a list that was linked to two
 * removed stores from being counted (and sent to the workflow) twice.
 */
export const SELECT_SQL = `
  select distinct on (pl.id)
         pl.id   as price_list_id,
         s.id    as store_id,
         s.name  as store_name,
         (select count(*)::int
            from price p
           where p.price_list_id = pl.id
             and p.deleted_at is null) as prices
    from price_list pl
    join store_store_pricing_price_list l on l.price_list_id = pl.id
    join store s on s.id = l.store_id
   where pl.deleted_at is null
     and s.deleted_at is not null
     and not exists (
           select 1
             from store_store_pricing_price_list live_link
             join store live_store on live_store.id = live_link.store_id
            where live_link.price_list_id = pl.id
              and live_store.deleted_at is null
         )
   order by pl.id, s.id`

type Row = { price_list_id: string; store_id: string; store_name: string | null; prices: number }

const NOT_TOUCHED =
  "Not touched: price lists with no store link, and any price list linked to a store that still exists."

export const removePriceListsOfRemovedStoresJob: MaintenanceJob = {
  id: JOB_ID,
  label: "Remove the price lists a removed store left behind",
  description:
    "Removing a partner store leaves its price lists active. Finds price lists whose only store is a removed one and removes them through Medusa's delete-price-lists workflow, 200 at a time. Never touches a price list with no store link or one linked to a store that still exists. Safe to run again: it continues with what is left.",
  params: [],
  run: async (container, { dry_run }): Promise<MaintenanceJobResult> => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

    const selected = await pg.raw(SELECT_SQL)
    const rows: Row[] = selected?.rows ?? []
    const ids = rows.map((r) => r.price_list_id)

    const byStore = new Map<string, { name: string; lists: number; withPrices: number }>()
    for (const r of rows) {
      const entry = byStore.get(r.store_id) ?? { name: r.store_name || "(no name)", lists: 0, withPrices: 0 }
      entry.lists += 1
      if (Number(r.prices) > 0) entry.withPrices += 1
      byStore.set(r.store_id, entry)
    }
    const withPrices = rows.filter((r) => Number(r.prices) > 0).length

    const changes: MaintenanceChange[] = [...byStore.entries()]
      .sort((a, b) => b[1].lists - a[1].lists)
      .map(([storeId, s]) => ({
        entity: "price_list",
        id: storeId,
        field: "deleted_at",
        before: `${s.lists} price lists, ${s.withPrices} holding prices`,
        after: "removed",
        note: `removed store "${s.name}" (${storeId}) is the only store of ${s.lists} price lists; ${s.withPrices} of them hold prices`,
      }))

    if (!ids.length) {
      return {
        job_id: JOB_ID,
        dry_run,
        applied: false,
        summary: `No price list is left behind by a removed store. ${NOT_TOUCHED}`,
        changes,
      }
    }

    const found = `${ids.length} price lists of ${byStore.size} removed store(s), ${withPrices} of them holding prices`

    if (dry_run) {
      return {
        job_id: JOB_ID,
        dry_run,
        applied: false,
        summary: `${found}, would be removed in ${Math.ceil(ids.length / BATCH_SIZE)} batches of ${BATCH_SIZE}. ${NOT_TOUCHED}`,
        changes,
      }
    }

    let removed = 0
    const errors: Array<{ id: string; message: string }> = []
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
      const batch = ids.slice(start, start + BATCH_SIZE)
      try {
        await deletePriceListsWorkflow(container).run({ input: { ids: batch } })
        removed += batch.length
      } catch (e: any) {
        errors.push({
          id: `batch ${start / BATCH_SIZE + 1} (${batch[0]} … ${batch[batch.length - 1]})`,
          message: e?.message || "failed",
        })
        break
      }
    }

    const remaining = ids.length - removed
    return {
      job_id: JOB_ID,
      dry_run,
      applied: removed > 0,
      summary: errors.length
        ? `Stopped on a failed batch: ${removed} of ${ids.length} price lists were removed, ${remaining} remain. Run again to continue. ${NOT_TOUCHED}`
        : `${removed} price lists of ${byStore.size} removed store(s) were removed (${withPrices} held prices), none remain. ${NOT_TOUCHED}`,
      changes,
      ...(errors.length ? { errors } : {}),
    }
  },
}
