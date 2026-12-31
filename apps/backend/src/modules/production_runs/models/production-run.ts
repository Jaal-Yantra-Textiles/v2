import { model } from "@medusajs/framework/utils"

const ProductionRun = model.define("production_runs", {
  id: model.id({ prefix: "prod_run" }).primaryKey(),
  status: model
    .enum([
      "draft",
      "pending_review",
      "approved",
      "sent_to_partner",
      "in_progress",
      "completed",
      "cancelled",
      // #1093 — a run whose assigned partner never accepted (2 reminders sent,
      // then capped) or who declined. Partner is unassigned; the run waits in
      // the admin reassignment queue for a new partner (re-dispatch reuses
      // dispatch-production-run). Distinct from cancelled: the work still needs
      // doing, just by someone else.
      "awaiting_reassignment",
    ])
    .default("pending_review"),
  run_type: model.enum(["production", "sample"]).default("production"),
  /**
   * The AGREED quantity — how many units this run was ordered for.
   *
   * 🔴 Nullable, and null means something specific: there is NO agreed amount
   * (#1676). Such a run is deliberately open-ended — ongoing work, billed as it
   * comes — and it opts out of the billed-quantity ceiling entirely, so nothing
   * refuses a payment claim against it. It has to be stated by a person at
   * creation; it is never inferred, and `0` is emphatically NOT it (`0` is a
   * broken number and still refuses).
   *
   * The `.default(1)` stays so that OMITTING the field keeps meaning "one
   * piece", exactly as it has for every existing row and caller. Only an
   * explicit `null` declares open-endedness.
   */
  quantity: model.float().default(1).nullable(),

  parent_run_id: model.text().nullable(),
  role: model.text().nullable(),

  // #1112 — nullable so a retail-fulfillment provenance run can be minted for a
  // product with NO backing design (product-only path). Design work-orders still
  // set it; the create workflow branches on its presence.
  design_id: model.text().nullable(),
  partner_id: model.text().nullable(),

  // Roadmap #6 Phase 4 — how the run is executed:
  //   in_house   = the owning partner manufactures it themselves
  //   outsourced = handed to another partner/vendor (sub_partner_id)
  // Lets partner cost tracking isolate self-made vs farmed-out work.
  execution_mode: model.enum(["in_house", "outsourced"]).default("in_house"),
  // The downstream partner a run is outsourced to (null for in_house).
  sub_partner_id: model.text().nullable(),

  product_id: model.text().nullable(),
  variant_id: model.text().nullable(),
  order_id: model.text().nullable(),
  order_line_item_id: model.text().nullable(),

  // Lifecycle timestamps
  accepted_at: model.dateTime().nullable(),
  started_at: model.dateTime().nullable(),
  finished_at: model.dateTime().nullable(),
  completed_at: model.dateTime().nullable(),
  cancelled_at: model.dateTime().nullable(),
  cancelled_reason: model.text().translatable().nullable(),

  // Stage notes (captured at each milestone by partner)
  finish_notes: model.text().translatable().nullable(),
  completion_notes: model.text().translatable().nullable(),

  // Output / yield (captured at completion by partner)
  produced_quantity: model.float().nullable(),
  /**
   * #3095 follow-up (founder, 2026-12-28) — how many of this run's pieces
   * ARRIVED where they were sent: the next stage's count at a handover, or the
   * producer's count at receipt. Null until a count exists. Written only for a
   * maker's estimate-job run, from its received transfers; a fixed-total
   * estimate job is paid for these pieces, not for the whole agreed total.
   */
  arrived_quantity: model.float().nullable(),
  /**
   * Founder, 2026-12-28 — pieces the maker HANDED OVER on its delivered
   * transfers: the shipped quantity on a courier transfer (a piece the courier
   * loses is a transit loss, claimed from the courier or absorbed by JYT —
   * never the maker's), the counted quantity on a hand-carried one (no carrier
   * to blame, so the count decides). Never above ordered. A maker's estimate
   * job is paid on this when set, else on `arrived_quantity`.
   */
  handed_over_quantity: model.float().nullable(),
  /**
   * Founder, 2026-12-28 — insure this run's pieces in transit. OFF by default;
   * the producer may ask for it. Applies to courier bookings on a carrier that
   * supports it (Delhivery B2B today) and is refused elsewhere, never silently
   * dropped. Insured + lost → a courier claim for staff; not insured → JYT
   * absorbs the loss.
   */
  insure_in_transit: model.boolean().default(false),
  rejected_quantity: model.float().nullable(),
  rejection_reason: model.text().translatable().nullable(),
  rejection_notes: model.text().translatable().nullable(),

  /**
   * #1596 — SHORT CLOSE. A run ordered for 9 and completed at 7 keeps 2 units
   * billable, because ordered-quantity headroom cannot tell "not made yet"
   * from "never will be made". This is the statement that settles it: from
   * here the billable ceiling is what was PRODUCED, not what was ordered.
   *
   * Typed columns rather than metadata: this decides how much money a partner
   * may still claim, and a metadata blob is not a contract (#1557).
   *
   * `short_closed_by` is an admin actor id, or the literal "system" when the
   * 30-day counter closed it. `short_closed_quantity` records what produced
   * was BELIEVED to be at the moment of closing — the ceiling itself is always
   * re-derived from the live `produced_quantity`, so a later upward correction
   * is honoured rather than frozen out.
   */
  short_closed_at: model.dateTime().nullable(),
  short_closed_by: model.text().nullable(),
  short_close_reason: model.text().nullable(),
  short_closed_quantity: model.float().nullable(),

  /**
   * ===== The OUTPUT review (#1805) ====================================
   *
   * A completed run's goods are looked at before anything is listed for sale:
   * approve creates the catalogue product, reject creates nothing.
   *
   * 🔴 A separate AXIS from `status`, deliberately. A rejected run stays
   * `completed`, because it WAS completed — the partner made the goods and is
   * still owed for `produced_quantity`, and billing (`payable-runs`, the
   * short-close ceiling) keys on that status. Moving the run to a terminal
   * `rejected` would quietly change what a partner may claim, and would erase
   * the fact that the work happened at all.
   *
   * Null means nobody has looked yet — which is exactly what the review queue
   * filters on. Before these columns existed, "rejected" was indistinguishable
   * from "unreviewed", so a rejected run came back in the list forever.
   *
   * Typed columns, not metadata: this decides whether something goes on sale
   * (#1557).
   */
  approval_decision: model.enum(["approved", "rejected"]).nullable(),
  approval_decided_at: model.dateTime().nullable(),
  /** Admin actor id, or "system". */
  approval_decided_by: model.text().nullable(),
  /**
   * Why. REQUIRED by the route for a rejection — a rejection with no reason is
   * the same dead end as no state at all, one step later.
   */
  approval_reason: model.text().nullable(),
  /**
   * What the approval PRODUCED. Names the catalogue product this run's output
   * was listed as, so an approved run can say what became of it — and so a
   * second run of the same design can be seen to share one product rather than
   * having quietly minted a second variant.
   */
  approved_product_id: model.text().nullable(),
  approved_variant_id: model.text().nullable(),

  /**
   * ===== WHERE the output was banked (#891 S1) ========================
   *
   * `stockFinishedGoodsStep` increments an inventory level at the PRODUCING
   * PARTNER's location, and the house fulfils from its own. Nothing recorded
   * the hop, so the split was invisible until it went negative:
   *
   *   12:37:28.956  child run completes (partner Devdaru)
   *   12:37:29.087  level created at Devdaru Store Warehouse = 1
   *   14:01:55      fulfillment ships from Dharamshala:  0 - 1 = -1
   *
   * A `-1` beside a `+1` elsewhere is a correct TOTAL with a wrong SPLIT —
   * one garment made, one shipped. The reason that took 84 minutes to see is
   * that the run could not say where its own goods went.
   *
   * Typed columns, not metadata: `resolveRunGoodsLocation` currently
   * RECONSTRUCTS this from partner -> store -> sales channel -> first stock
   * location, which is only correct for goods that have never moved. This is
   * the record that replaces the reconstruction (#1557).
   *
   * All three are null for every run completed before this shipped, and for
   * any run that banked nothing (rejected output, an aggregate parent, a
   * design with no variant). Null means UNRECORDED, never "at no location" —
   * a reader must keep the reconstruction as its fallback.
   */
  stocked_at_location_id: model.text().nullable(),
  /** How many units were actually banked there — not what was ordered. */
  stocked_quantity: model.float().nullable(),
  stocked_at: model.dateTime().nullable(),
  /**
   * #2753 — exactly what was banked, item by item:
   * `[{ inventory_item_id, location_id, quantity }]`. Read by the write-off
   * when a maker's job fails its last quality check. Null on runs completed
   * before it existed (a reader must not guess from it).
   */
  stocked_lines: model.json().nullable(),

  /**
   * #2271 — the split the run is EXPECTED to make, per size/colour, set before
   * production: `[{ size_label, color, quantity }]`. Adds up to `quantity`.
   * It is the default a partner confirms against at completion. See
   * `workflows/production-runs/lib/run-output.ts`.
   */
  planned_output: model.json().nullable(),
  /**
   * #2271 — the split the run ACTUALLY made, in good units, as confirmed at
   * completion (or taken from the plan / the run's only combination). Null
   * means the run states several combinations and nobody said which: stock
   * must not guess one.
   */
  produced_output: model.json().nullable(),

  /**
   * ===== WHERE the output should GO next (set by staff) ================
   *
   * `stocked_at_location_id` above says where the goods ARE. These say where
   * the maker should SEND them once the run is finished: one of our stock
   * locations, or the customer of an order (that order's shipping address).
   *
   * Typed columns, not metadata: this decides where a courier is booked to.
   * All null = staff have not said; a partner transfer with no destination of
   * its own is then refused. A child run does NOT inherit its parent's
   * destination: a middle stage must never ship to the final customer.
   */
  send_to_kind: model.enum(["location", "customer"]).nullable(),
  /** Stock location id, when `send_to_kind` is "location". */
  send_to_location_id: model.text().nullable(),
  /** Order whose shipping address is used, when `send_to_kind` is "customer". */
  send_to_order_id: model.text().nullable(),
  /**
   * Who set it. A place JYT set cannot be changed by the producer. `default`:
   * the producer's only warehouse, filled in when the job started. Null:
   * nothing set, or set before this was kept.
   */
  send_to_set_by: model.enum(["jyt", "producer", "default"]).nullable(),

  // Cost
  partner_cost_estimate: model.float().nullable(),
  cost_type: model.enum(["per_unit", "total"]).default("total").nullable(),
  /** The part of an agreed total that is paid once, however many pieces are made: a sample's pattern. */
  fixed_pay: model.float().nullable(),
  /**
   * What this run's cost is DENOMINATED IN (#1979).
   *
   * 🔴 The cost used to be a bare number with no currency anywhere on the run.
   * `RunCostSummary` had no currency field either, so when approval turned a
   * run's cost into a listed price it had to GUESS — and the guess it made was
   * the store's default. On a EUR store that listed a cost of ₹2,634.75 as
   * €2,634.75, about 110× the real figure.
   *
   * Nullable, and null means "not stated" rather than any particular currency:
   * every run that existed before this column reads as unstated, which is the
   * truth about them. Approval falls back to the design's `cost_currency` and
   * then to INR, so an unstated run behaves exactly as it did.
   *
   * ⚠️ Lowercased 3-letter code, matched to how prices are stored. It is the
   * currency of `partner_cost_estimate` AND of everything `computeRunCostSummary`
   * derives from the run's consumption logs, because those are the same money.
   */
  cost_currency: model.text().nullable(),

  /**
   * #2322 — the partner made these pieces on OUR material and pays us this
   * share (0-100) of the GROSS sale price of every piece sold. Null = no such
   * arrangement (the normal case: we pay the partner). Owed = Σ(sold qty ×
   * unit price) × percent / 100, computed from `production_run_sale` rows.
   */
  profit_share_percent: model.float().nullable(),

  // Dispatch state
  dispatch_state: model
    .enum(["idle", "awaiting_templates", "completed"])
    .default("idle"),
  dispatch_started_at: model.dateTime().nullable(),
  dispatch_completed_at: model.dateTime().nullable(),
  /**
   * INTENT, recorded at APPROVAL — the names an approver said the run should be
   * dispatched with. Written only by `approve-production-run`, and only when the
   * assignment named templates; a run whose templates are chosen later at
   * dispatch time keeps this null forever. It is NOT evidence of what ran.
   */
  dispatch_template_names: model.json().nullable(),
  /**
   * The same INTENT, said properly (#1268). `dispatch_template_names` records a
   * label, and a label is not an identity: two templates can share one (#1261),
   * in which case dispatch refuses the name outright and the approval it came
   * from can no longer be carried out. Ids survive the
   * `deduplicate-task-template-names` job renaming a row, too.
   *
   * Preferred over the names wherever both are present. Still INTENT — what an
   * approver asked for, not what happened; `dispatched_template_ids` is the
   * record of what actually went out.
   */
  dispatch_template_ids: model.json().nullable(),
  /**
   * RECORD, written when the run is actually dispatched — the ids of the task
   * templates that were resolved and instantiated. Written by
   * `send-production-run-to-production`, which every dispatch path goes through.
   *
   * IDS, not names, deliberately: a name is not an identity (#1261 — prod had
   * two `Stitching` rows differing only by category), and names are renameable,
   * as the `deduplicate-task-template-names` job does. An id still answers
   * "which process did this run actually follow?" after a rename.
   *
   * Before this existed the only evidence was the tasks themselves, so template
   * recovery had to do archaeology on them and lost the answer entirely if they
   * were deleted.
   */
  dispatched_template_ids: model.json().nullable(),

  snapshot: model.json(),
  captured_at: model.dateTime(),
  depends_on_run_ids: model.json().nullable(),

  /**
   * Stage-0 dependencies that are NOT production runs (#1529).
   *
   * A chain often starts with someone SUPPLYING rather than making: a weaver
   * receives an inventory order, and the designer who works that cloth cannot
   * begin until it is physically with them. That edge could not be expressed
   * before — `depends_on_run_ids` only ever points at production runs — so the
   * supplying stage sat outside the graph entirely and the stage after it had
   * to be released by hand.
   *
   * Held to the same rule as the run edge and deliberately the STRICTER reading
   * of it: an inventory order counts as met at `Delivered`, not at `Shipped`.
   * `Shipped` only says the goods left the supplier; the partner downstream
   * needs them in hand, and releasing a stage whose materials are still in
   * transit makes a run look startable when nothing can be started.
   */
  depends_on_inventory_order_ids: model.json().nullable(),

  // Lifecycle workflow transaction ID — used to signal async steps
  lifecycle_transaction_id: model.text().nullable(),

  // #1093 — actionable-reminder state machine.
  //   reminder_count   how many reminders have been SENT in the current cycle
  //                    (a "cycle" = a single reminder_kind bucket). Capped at 2;
  //                    the 2nd warns of reassignment, then the run escalates.
  //   reminder_kind    the bucket the count belongs to (assignment_pending /
  //                    not_started / idle). When the run moves to a new bucket
  //                    the count resets so each stage gets its own 2 reminders.
  //   last_reminded_at timestamp of the most recent reminder send.
  //   reminder_status  cycle lifecycle: "active" (reminding), "escalated" (cap
  //                    hit on an already-accepted run → admin notified, no
  //                    reassignment), "closed" (partner acted / run left the
  //                    bucket). null = never reminded. assignment_pending caps
  //                    move the RUN status to awaiting_reassignment instead.
  reminder_count: model.number().default(0),
  reminder_kind: model.text().nullable(),
  last_reminded_at: model.dateTime().nullable(),
  reminder_status: model
    .enum(["active", "escalated", "closed"])
    .nullable(),

  // #1093 — the partner a run was unassigned FROM when it entered
  // awaiting_reassignment (reminder cap or decline). Audit-only; re-dispatch
  // assigns a fresh partner_id.
  previous_partner_id: model.text().nullable(),

  // #1228 — how many times the reminder cap has re-nudged the SAME partner
  // instead of parking the run. Budget comes from the stored policy
  // (`reassignment.same_partner_retries`, default 1). Once spent, the next cap
  // parks the run in awaiting_reassignment as before. Reset to 0 whenever a
  // partner is (re)assigned, so each partner gets its own budget.
  reassign_retry_count: model.number().default(0),

  metadata: model.json().nullable(),
})

export default ProductionRun
