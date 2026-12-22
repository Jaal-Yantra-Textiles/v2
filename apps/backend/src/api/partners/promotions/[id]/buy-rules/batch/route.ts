import { RuleType } from "@medusajs/framework/utils"

import { batchRulesHandler } from "../../../helpers"

export const POST = batchRulesHandler(RuleType.BUY_RULES)
