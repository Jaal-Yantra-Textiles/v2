import { model } from "@medusajs/framework/utils"

/**
 * One unbroken stretch of one version on JYT's own main server. Dedicated
 * servers wait for a version to have run here for a full day.
 */
const MainBuildRun = model.define("main_build_run", {
  id: model.id({ prefix: "mbr" }).primaryKey(),
  commit: model.text(),
  started_at: model.dateTime(),
  last_seen_at: model.dateTime(),
})

export default MainBuildRun
