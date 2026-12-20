import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { saveRateCards } from "../../../lib/carrier-rate-card-store"
import { cardsFromDtdcContract, DtdcContractFile, RateCardInput } from "../../../lib/dtdc-contract-cards"
import { CARRIER_RATE_CARD_MODULE } from "../../../modules/carrier_rate_card"
import CarrierRateCardService from "../../../modules/carrier_rate_card/service"

/**
 * GET /admin/carrier-rate-cards — #2949. Active cards by default;
 * `?all=true` includes replaced ones.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const svc = req.scope.resolve<CarrierRateCardService>(CARRIER_RATE_CARD_MODULE)
  const all = String((req.query as any)?.all ?? "") === "true"
  const cards = await svc.listCarrierRateCards(all ? {} : { is_active: true }, {
    order: { carrier: "ASC", service: "ASC", valid_from: "DESC" },
  })
  res.json({ carrier_rate_cards: cards, count: cards.length })
}

/**
 * POST /admin/carrier-rate-cards — save cards (or build them from the DTDC
 * contract file). A card replaces the active one for the same carrier +
 * service. `preview: true` writes nothing.
 *
 * 🔒 The numbers come in the request body from a private file; they are never
 * in the (public) repo.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const body = req.validatedBody as {
    cards?: RateCardInput[]
    dtdc_contract?: DtdcContractFile
    preview?: boolean
  }
  let cards: RateCardInput[]
  try {
    cards = body.cards ?? cardsFromDtdcContract(body.dtdc_contract as DtdcContractFile)
  } catch (e: any) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
  }
  if (body.preview) {
    return res.json({ preview: true, carrier_rate_cards: cards, count: cards.length })
  }
  const saved = await saveRateCards(req.scope, cards)
  res.json({ carrier_rate_cards: saved, count: saved.length })
}
