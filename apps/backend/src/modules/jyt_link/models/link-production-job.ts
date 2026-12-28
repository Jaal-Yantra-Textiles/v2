import { model } from "@medusajs/framework/utils"

/**
 * #3062 slice 4 — production over the link. One write a dedicated instance
 * made through `/link/production/*`, kept so the same write sent again (a
 * retry, a lost answer) returns what the first one did and changes nothing.
 *
 * `reference_id` is the instance's own id for the write, unique per partner
 * and kind. The partner is always the registry entry that signed the call,
 * never a value from the body.
 *
 *  - `design`           → `design_id` is the design JYT made for it;
 *  - `estimate_request` → `design_id` + `inquiry_id`: one stage sent to makers.
 *                         The sync reads these rows to know which jobs are the
 *                         instance's;
 *  - `quality_check`    → `result` is the check it recorded.
 */
const LinkProductionJob = model.define("link_production_job", {
  id: model.id({ prefix: "lpj" }).primaryKey(),
  partner_id: model.text().index(),
  kind: model.enum(["design", "estimate_request", "quality_check", "task_template"]),
  reference_id: model.text(),
  design_id: model.text().nullable(),
  inquiry_id: model.text().nullable(),
  /**
   * Fingerprint of what the first call asked (`linkBodyHash`). A repeat with
   * the same reference but another fingerprint is refused (409), never
   * answered with the first result.
   */
  request_hash: model.text().nullable(),
  /** What the first call answered, returned again on a replay. */
  result: model.json().nullable(),
  metadata: model.json().nullable(),
}).indexes([
  {
    name: "IDX_link_production_job_partner_kind_ref_unique",
    on: ["partner_id", "kind", "reference_id"],
    unique: true,
    where: "deleted_at IS NULL",
  },
])

export default LinkProductionJob
