import { model } from "@medusajs/framework/utils";

/**
 * What JYT staff say about weaving a fabric: how many days it takes (a range,
 * counted from when JYT orders it) and how much its maker has ready now.
 * One row per material. Empty days = not known, and never guessed. Its own
 * table so that reading a raw material never hands these figures to a partner.
 */
const MaterialWeaving = model
  .define("material_weaving", {
    id: model.id({ prefix: "mweave" }).primaryKey(),
    raw_material_id: model.text(),
    days_min: model.number().nullable(),
    days_max: model.number().nullable(),
    /** In the material's own unit. Null = none ready. */
    ready_quantity: model.float().nullable(),
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["raw_material_id"], name: "uniq_material_weaving_raw_material", unique: true, where: "deleted_at IS NULL" }]);

export default MaterialWeaving;
