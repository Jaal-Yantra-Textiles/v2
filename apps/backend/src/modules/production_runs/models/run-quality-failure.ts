import { model } from "@medusajs/framework/utils"

/**
 * #3095 — pieces of a COMPLETED run that failed a quality check afterwards.
 *
 * Recorded by staff or by the maker on the run. What happens next depends on
 * whose fault it was (founder, 2026-12-27):
 *
 * - `not_maker` — nothing happens to the maker's pay, ever.
 * - `maker` — REWORK first: a task asks the maker to remake the pieces
 *   (`status: rework`). Remade → `reworked`, no money moves. If rework fails
 *   or is refused, staff settle it: `quantity × rate` comes off the run's held
 *   payout first, and anything beyond becomes an Open partner credit — money
 *   the maker owes, which staff apply to a later payout or cancel (write off).
 *   Staff may also `waive` it.
 *
 * `rate` is frozen when the failure is recorded: the run's agreed per-piece
 * rate, or its total ÷ pieces ordered for a run costed as a total. A later
 * rate edit must not change what an already-recorded failure costs.
 *
 * Kept in the production_runs module: it belongs to a run and is read beside
 * it; a module of its own would be a second config registration for one table.
 */
const RunQualityFailure = model
  .define("run_quality_failure", {
    id: model.id({ prefix: "rqf" }).primaryKey(),

    production_run_id: model.text().searchable(),
    partner_id: model.text(),
    design_id: model.text().nullable(),

    quantity: model.number(),
    fault: model.enum(["maker", "not_maker"]),
    reason: model.text(),
    notes: model.text().nullable(),
    photos: model.json().nullable(),

    recorded_by_type: model.enum(["partner", "admin"]),
    recorded_by: model.text().nullable(),

    status: model.enum(["open", "rework", "reworked", "deducted", "waived"]).default("open"),
    rework_tries: model.number().default(0),
    rework_task_id: model.text().nullable(),

    /** Per-piece rate frozen at record time, and quantity × rate. */
    rate: model.bigNumber(),
    amount: model.bigNumber(),
    currency_code: model.text().default("inr"),

    /** Where the money came from when settled: the held payout, then a credit. */
    deducted_from_submission_id: model.text().nullable(),
    deducted_from_held: model.bigNumber().nullable(),
    credit_id: model.text().nullable(),
    credited_amount: model.bigNumber().nullable(),

    resolved_at: model.dateTime().nullable(),
    resolved_by: model.text().nullable(),

    metadata: model.json().nullable(),
  })
  .indexes([{ on: ["production_run_id"] }, { on: ["rework_task_id"] }])

export default RunQualityFailure
