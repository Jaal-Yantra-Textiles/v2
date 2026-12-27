import { MedusaService } from "@medusajs/framework/utils"

import ProductionRun from "./models/production-run"
import ProductionRunActivity from "./models/production-run-activity"
import ProductionRunPartnerTask from "./models/production-run-partner-task"
import ProductionRunReminder from "./models/production-run-reminder"
import ProductionRunSale from "./models/production-run-sale"
import ProductionRunSettlement from "./models/production-run-settlement"
import RunQualityFailure from "./models/run-quality-failure"

class ProductionRunService extends MedusaService({
  ProductionRun,
  ProductionRunActivity,
  ProductionRunPartnerTask,
  ProductionRunReminder,
  ProductionRunSale,
  ProductionRunSettlement,
  RunQualityFailure,
}) {
  constructor() {
    super(...arguments)
  }
}

export default ProductionRunService
