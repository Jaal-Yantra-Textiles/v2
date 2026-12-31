import {
  JYT_FREIGHT_PRODUCER_SHARE,
  JYT_MATERIAL_FEE_BPS,
  availableToAttach,
  cancelReleaseDecision,
  claimRefusal,
  cutSettlementDecision,
  cutSettlementPaymentCase,
  earmarkedKeysByRun,
  holdLapsed,
  JYT_MATERIAL_MIN_LENGTH,
  jytMaterialConfig,
  leftoverDecision,
  leftoverQuantity,
  lineHeldQuantity,
  materialHoldsJob,
  minimumAttachQuantity,
  minimumRefusal,
  onAccountRefusal,
  planCutSettlement,
  planHoldDrawdown,
  planQualityFailure,
  priceJytMaterial,
  producerCurrency,
  producerFreightShare,
  receiptOutcome,
  sampleNeedRefusal,
  whyNotOffered,
  withdrawRefusal,
} from "../jyt-material"

/**
 * #2990 — JYT's own material on a producer's bill. The founder's rules, as
 * arithmetic: what is offered, what it costs, when the limit refuses, what a
 * short count takes off, and what licenses a deduction at a maker's warehouse.
 */
describe("JYT material rules (#2990)", () => {
  it("says what a sample needs with the unit short, as the portal writes it", () => {
    const rest = "of this fabric. Take at least that much."
    expect(sampleNeedRefusal({ needs: 3, unit: "Meter" })).toBe(`This sample needs 3 m ${rest}`)
    expect(sampleNeedRefusal({ needs: 0.4, unit: "Kilogram" })).toBe(`This sample needs 0.4 kg ${rest}`)
    expect(sampleNeedRefusal({ needs: 2, unit: null })).toBe(`This sample needs 2 ${rest}`)
  })

  describe("price", () => {
    it("is cost + 10% fee on the cost + GST on both, each kept apart", () => {
      expect(JYT_MATERIAL_FEE_BPS).toBe(1000)
      // 12.5 m at ₹400: cost 5000, fee 500, GST 5% of 5500 = 275.
      expect(priceJytMaterial({ unit_cost: 400, quantity: 12.5, fee_bps: 1000, gst_bps: 500 })).toEqual({
        cost_amount: 5000,
        fee_amount: 500,
        gst_amount: 275,
        amount: 5775,
      })
    })

    it("rounds the total to whole rupees but keeps paise on the parts", () => {
      const p = priceJytMaterial({ unit_cost: 333.33, quantity: 1.5, fee_bps: 1000, gst_bps: 500 })
      expect(p.cost_amount).toBe(500)
      expect(p.fee_amount).toBe(50)
      expect(p.gst_amount).toBe(27.5)
      expect(p.amount).toBe(578)
    })

    it("reads the fee from the env only within bounds", () => {
      expect(jytMaterialConfig({}).fee_bps).toBe(1000)
      expect(jytMaterialConfig({ JYT_MATERIAL_FEE_BPS: "1200" }).fee_bps).toBe(1200)
      expect(jytMaterialConfig({ JYT_MATERIAL_FEE_BPS: "-5" }).fee_bps).toBe(1000)
      expect(jytMaterialConfig({ JYT_MATERIAL_HOLD_DAYS: "abc" }).hold_days).toBe(7)
    })
  })

  describe("what is offered (fails closed)", () => {
    it("offers only a raw material with a positive unit cost in INR", () => {
      expect(whyNotOffered({ unit_cost: 450, cost_currency: "INR" })).toBeNull()
      expect(whyNotOffered({ unit_cost: 450 })).toBeNull()
      expect(whyNotOffered(null)).toMatch(/not a raw material/)
      expect(whyNotOffered({ unit_cost: null })).toMatch(/no unit cost/)
      expect(whyNotOffered({ unit_cost: 0 })).toMatch(/no unit cost/)
      expect(whyNotOffered({ unit_cost: "abc" })).toMatch(/no unit cost/)
      expect(whyNotOffered({ unit_cost: 10, cost_currency: "usd" })).toMatch(/USD/)
    })

    it("bills an Indian or unrecorded partner in INR, anyone else is refused", () => {
      expect(producerCurrency({ currency_code: "INR" })).toBe("inr")
      expect(producerCurrency({})).toBe("inr")
      expect(producerCurrency({ country_code: "in" })).toBe("inr")
      expect(producerCurrency({ currency_code: "aud" })).toBe("aud")
      expect(producerCurrency({ country_code: "AU" })).toBe("other")
    })
  })

  describe("never more than stocked minus reserved", () => {
    it("counts reservations and claims not yet reserved", () => {
      expect(availableToAttach({ stocked: 20, reserved: 5 })).toBe(15)
      expect(availableToAttach({ stocked: 20, reserved: 5, pending: 12 })).toBe(3)
      expect(availableToAttach({ stocked: 2, reserved: 5 })).toBe(0)
    })

    it("refuses more than is free, in plain words", () => {
      expect(claimRefusal({ available: 3, wanted: 3 })).toBeNull()
      expect(claimRefusal({ available: 3, wanted: 3.5, unit: "Meter" })).toBe(
        "Only 3 meter is available now. Lower the quantity and try again."
      )
      expect(claimRefusal({ available: 0, wanted: 1 })).toMatch(/taken by someone else/)
      expect(claimRefusal({ available: 3, wanted: 0 })).toMatch(/above zero/)
    })
  })

  describe("minimum attach (founder: 3 m)", () => {
    it("is 3 metres for a material sold by the metre", () => {
      expect(JYT_MATERIAL_MIN_LENGTH).toBe(3)
      expect(minimumAttachQuantity({ unit: "Meter", available: 20 })).toBe(3)
      expect(minimumRefusal({ unit: "Meter", available: 20, wanted: 2.9 })).toBe(
        "The smallest amount of this material you can take is 3 metre."
      )
      expect(minimumRefusal({ unit: "Meter", available: 20, wanted: 3 })).toBeNull()
      expect(minimumRefusal({ unit: "Meter", available: 20, wanted: 12.5 })).toBeNull()
    })

    it("when less than 3 m is left, only the whole remainder may be taken", () => {
      expect(minimumAttachQuantity({ unit: "Meter", available: 2.5 })).toBe(2.5)
      expect(minimumRefusal({ unit: "Meter", available: 2.5, wanted: 2 })).toMatch(/Take all 2\.5 metre/)
      expect(minimumRefusal({ unit: "Meter", available: 2.5, wanted: 2.5 })).toBeNull()
    })

    it("has no minimum for materials not sold by the metre", () => {
      for (const unit of ["Kilogram", "Gram", "Piece", "Roll", "Yard", "Other", null]) {
        expect(minimumAttachQuantity({ unit, available: 20 })).toBeNull()
        expect(minimumRefusal({ unit, available: 20, wanted: 0.5 })).toBeNull()
      }
    })
  })

  describe("on account (trusted partner)", () => {
    const base = { enabled: true, limit: 10000, outstanding: 0, amount: 5000 }

    it("allows an attach that stays within the limit", () => {
      expect(onAccountRefusal(base)).toBeNull()
      expect(onAccountRefusal({ ...base, outstanding: 5000 })).toBeNull()
    })

    it("refuses a partner the switch is not on for", () => {
      expect(onAccountRefusal({ ...base, enabled: false })).toMatch(/pays for materials before/)
    })

    it("has NO default limit: with none set, on account is refused", () => {
      expect(onAccountRefusal({ ...base, limit: null })).toMatch(/has not set your limit/)
      expect(onAccountRefusal({ ...base, limit: undefined })).toMatch(/has not set your limit/)
      expect(onAccountRefusal({ ...base, limit: "" })).toMatch(/has not set your limit/)
    })

    it("an explicit 'unlimited' choice takes any amount; a missing limit is still refused", () => {
      expect(onAccountRefusal({ ...base, limit: null, unlimited: true, outstanding: 9_000_000, amount: 500_000 })).toBeNull()
      expect(onAccountRefusal({ ...base, limit: null, unlimited: false })).toMatch(/has not set your limit/)
      expect(onAccountRefusal({ ...base, limit: null, unlimited: null })).toMatch(/has not set your limit/)
      // The switch still rules: unlimited does nothing for a partner who is not trusted.
      expect(onAccountRefusal({ ...base, enabled: false, unlimited: true })).toMatch(/pays for materials before/)
    })

    it("refuses going over the limit and says how much is left", () => {
      const msg = onAccountRefusal({ ...base, outstanding: 7000 })
      expect(msg).toMatch(/over your limit of ₹10,000/)
      expect(msg).toMatch(/₹3,000 more on account/)
    })

    it("a limit of 0 refuses everything (never free)", () => {
      expect(onAccountRefusal({ ...base, limit: 0, amount: 1 })).toMatch(/over your limit/)
    })
  })

  describe("the maker's job waits for the fabric", () => {
    const job = { maker_partner_id: "maker_a", maker_location_id: "loc_a" }

    it("holds the job while any line is unpaid", () => {
      expect(materialHoldsJob([{ status: "awaiting_payment", quantity: 1 }], job)).toBe("material_unpaid")
      expect(materialHoldsJob([{ status: "awaiting_payment", quantity: 1 }], { ...job, later_stage: true })).toBe("material_unpaid")
    })

    it("holds a first-stage job until the fabric is at THIS maker's warehouse", () => {
      expect(materialHoldsJob([{ status: "active", quantity: 1, location_id: "jyt_wh" }], job)).toBe("material_not_at_maker")
      expect(materialHoldsJob([{ status: "active", quantity: 1, location_id: "loc_a", maker_partner_id: "maker_a" }], job)).toBeNull()
    })

    it("ignores lapsed and withdrawn lines, and lines meant for another maker", () => {
      expect(materialHoldsJob([{ status: "lapsed", quantity: 1 }, { status: "cancelled", quantity: 1 }], job)).toBeNull()
      expect(
        materialHoldsJob([{ status: "active", quantity: 1, location_id: "jyt_wh", maker_partner_id: "maker_b" }], job)
      ).toBeNull()
    })

    it("does not wait on fabric for a later stage (it gets pieces, not cloth)", () => {
      expect(materialHoldsJob([{ status: "active", quantity: 1, location_id: "jyt_wh" }], { ...job, later_stage: true })).toBeNull()
    })

    it("no lines, no hold", () => {
      expect(materialHoldsJob([], job)).toBeNull()
      expect(materialHoldsJob(null, job)).toBeNull()
    })
  })

  describe("the maker's incoming check", () => {
    const line = { quantity: 10, unit_cost: 400, fee_bps: 1000, gst_bps: 500, amount: 4620 }

    it("a full count takes nothing off", () => {
      expect(receiptOutcome(line, 10)).toEqual({ accepted_quantity: 10, shortfall_quantity: 0, new_amount: 4620, credit: 0 })
      // More than was sent is still only what was billed.
      expect(receiptOutcome(line, 11).accepted_quantity).toBe(10)
    })

    it("short fabric lowers the line to what was accepted", () => {
      // 8 m: cost 3200 + fee 320 + GST 176 = 3696.
      expect(receiptOutcome(line, 8)).toEqual({ accepted_quantity: 8, shortfall_quantity: 2, new_amount: 3696, credit: 924 })
    })

    it("damaged fabric is counted but not accepted", () => {
      expect(receiptOutcome(line, 10, 1.5)).toMatchObject({ accepted_quantity: 8.5, shortfall_quantity: 1.5 })
    })

    it("an empty parcel credits the whole line", () => {
      expect(receiptOutcome(line, 0)).toMatchObject({ accepted_quantity: 0, new_amount: 0, credit: 4620 })
    })
  })

  describe("consumption", () => {
    it("draws the cut down from the oldest line first", () => {
      const lines = [
        { id: "a", quantity: 5, accepted_quantity: 4, consumed_quantity: 1 },
        { id: "b", quantity: 6, accepted_quantity: null, consumed_quantity: null },
      ]
      expect(lineHeldQuantity(lines[0])).toBe(3)
      expect(planHoldDrawdown(lines, 4.5)).toEqual([
        { line_id: "a", take: 3, consumed_after: 4, held_after: 0 },
        { line_id: "b", take: 1.5, consumed_after: 1.5, held_after: 4.5 },
      ])
      expect(planHoldDrawdown(lines, 0)).toEqual([])
    })

    it("licenses a deduction only for a PAID line of the run's design at the run's maker's warehouse", () => {
      const runs = [
        { id: "run_1", design_id: "d1", location_id: "maker_wh" },
        { id: "run_2", design_id: "d2", location_id: "maker_wh" },
        { id: "run_3", design_id: "d1", location_id: null },
      ]
      const lines = [
        { design_id: "d1", inventory_item_id: "silk", location_id: "maker_wh", status: "active" },
        { design_id: "d1", inventory_item_id: "cotton", location_id: "jyt_wh", status: "active" },
        { design_id: "d2", inventory_item_id: "silk", location_id: "maker_wh", status: "awaiting_payment" },
      ]
      const keys = earmarkedKeysByRun(runs, lines)
      expect(Array.from(keys.run_1 ?? [])).toEqual(["silk@maker_wh"])
      expect(keys.run_2).toBeUndefined()
      expect(keys.run_3).toBeUndefined()
    })
  })

  describe("withdraw and lapse", () => {
    it("refuses a withdraw once any of it is cut, or when it is no longer attached", () => {
      expect(withdrawRefusal({ status: "active", quantity: 5, consumed_quantity: 0 })).toBeNull()
      expect(withdrawRefusal({ status: "active", quantity: 5, consumed_quantity: 0.5 })).toMatch(/already been cut/)
      expect(withdrawRefusal({ status: "lapsed", quantity: 5 })).toMatch(/no longer attached/)
    })

    it("refuses fabric in use at the maker, and a line JYT already replaced for free", () => {
      const counted = { status: "active", quantity: 10, consumed_quantity: 0, received_at: "2026-12-22T00:00:00Z" }
      expect(withdrawRefusal(counted, { open_runs_at_maker: 1 })).toMatch(/run is still open/)
      expect(withdrawRefusal(counted, { open_runs_at_maker: 0 })).toBeNull()
      // Not counted in yet: an open run does not hold it (it is still on its way).
      expect(withdrawRefusal({ ...counted, received_at: null }, { open_runs_at_maker: 1 })).toBeNull()
      expect(
        withdrawRefusal({ ...counted, metadata: { quality_failure: { remedy: "replace", replacement_line_id: "pbmat_r" } } })
      ).toMatch(/replaced part of this fabric/)
      // A credit for bad metres is already off the bill: withdraw credits only the rest.
      expect(withdrawRefusal({ ...counted, metadata: { quality_failure: { remedy: "credit" } } })).toBeNull()
    })

    it("lapses only an unpaid hold past its date", () => {
      const now = new Date("2026-12-21T10:00:00Z")
      expect(holdLapsed({ status: "awaiting_payment", expires_at: "2026-12-21T09:59:59Z" }, now)).toBe(true)
      expect(holdLapsed({ status: "awaiting_payment", expires_at: "2026-12-21T10:00:01Z" }, now)).toBe(false)
      expect(holdLapsed({ status: "active", expires_at: "2026-12-01T00:00:00Z" }, now)).toBe(false)
      expect(holdLapsed({ status: "awaiting_payment", expires_at: null }, now)).toBe(false)
    })
  })

  describe("freight (founder: half to the producer)", () => {
    it("bills the producer half the actual freight, rounded down to the paisa, no fee", () => {
      expect(JYT_FREIGHT_PRODUCER_SHARE).toBe(0.5)
      expect(producerFreightShare(300)).toBe(150)
      expect(producerFreightShare(301)).toBe(150.5)
      // ₹101.01 → half is ₹50.505: the producer pays ₹50.50.
      expect(producerFreightShare(101.01)).toBe(50.5)
      expect(producerFreightShare(0)).toBe(0)
    })
  })

  describe("leftover after the run (founder: JYT owns the fabric)", () => {
    it("returns only what is really left: attached less cut, never more than held or than stands there", () => {
      expect(leftoverQuantity({ quantity: 6, accepted_quantity: 6, consumed_quantity: 4 }, 6)).toBe(2)
      expect(leftoverQuantity({ quantity: 10, accepted_quantity: 9, consumed_quantity: 0 }, 20)).toBe(9)
      expect(leftoverQuantity({ quantity: 10, accepted_quantity: 9, consumed_quantity: 3 }, 4)).toBe(4)
      expect(leftoverQuantity({ quantity: 5, accepted_quantity: 5, consumed_quantity: 7 }, 3)).toBe(0)
    })

    it("waits for consumption to come off stock, and FLAGS a run with nothing logged", () => {
      expect(leftoverDecision({ logged: 1, unapplied: 1 })).toMatchObject({ action: "wait" })
      expect(leftoverDecision({ logged: 0, unapplied: 0 })).toMatchObject({ action: "flag" })
      expect(leftoverDecision({ logged: 0, unapplied: 0, admin_confirmed: true })).toEqual({ action: "close" })
      expect(leftoverDecision({ logged: 2, unapplied: 0 })).toEqual({ action: "close" })
    })
  })

  describe("the design or the run is called off (founder: cancel before cutting releases the hold)", () => {
    const untouched = { status: "active", consumed_quantity: 0 }

    it("releases a line nothing was cut from, paid or not", () => {
      expect(cancelReleaseDecision({ line: untouched, logged: 0, other_open_runs: 0 })).toEqual({ action: "release" })
      expect(cancelReleaseDecision({ line: { status: "awaiting_payment", consumed_quantity: null }, logged: 0, other_open_runs: 0 })).toEqual({
        action: "release",
      })
    })

    it("never releases cut fabric on a guess: it is flagged for an admin", () => {
      expect(cancelReleaseDecision({ line: { status: "active", consumed_quantity: 0.5 }, logged: 0, other_open_runs: 0 })).toMatchObject({
        action: "flag",
      })
      // Logged but not yet off stock: the line's own count still reads 0.
      expect(cancelReleaseDecision({ line: untouched, logged: 1, other_open_runs: 0 })).toMatchObject({ action: "flag" })
    })

    it("leaves the fabric alone while another run of the design is open", () => {
      expect(cancelReleaseDecision({ line: untouched, logged: 0, other_open_runs: 1 })).toMatchObject({ action: "skip" })
    })

    it("does nothing to a line that is already closed, lapsed or taken back", () => {
      for (const status of ["closed", "lapsed", "cancelled"]) {
        expect(cancelReleaseDecision({ line: { status, consumed_quantity: 0 }, logged: 0, other_open_runs: 0 })).toMatchObject({ action: "skip" })
      }
    })
  })

  describe("part-cut fabric on cancelled work (founder: the producer pays for the cut metres only)", () => {
    // 10 m at ₹200: 2000 + 200 fee + 110 GST = ₹2,310.
    const line = { status: "active", quantity: 10, accepted_quantity: 10, consumed_quantity: 4, unit_cost: 200, fee_bps: 1000, gst_bps: 500, amount: 2310 }
    const applied = (q: number) => ({ is_committed: true, inventory_applied_at: "2030-01-01T00:00:00.000Z", inventory_applied_quantity: q })

    it("4 m cut of 10: the producer pays for 4 m at the line's own price, 6 m is released", () => {
      // 4 m: 800 + 80 + 44 = ₹924.
      expect(planCutSettlement({ line, cut_quantity: 4, credited_so_far: 0 })).toEqual({
        refusal: null,
        cut_quantity: 4,
        released_quantity: 6,
        unlogged_cut_quantity: 0,
        old_amount: 2310,
        new_amount: 924,
        credit: 1386,
      })
    })

    it("is the same sum as the attach price for those metres (no new formula)", () => {
      for (const cut of [0.5, 3, 4.25, 9.999]) {
        const plan: any = planCutSettlement({ line: { ...line, consumed_quantity: 0 }, cut_quantity: cut, credited_so_far: 0 })
        expect(plan.new_amount).toBe(priceJytMaterial({ unit_cost: 200, quantity: cut, fee_bps: 1000, gst_bps: 500 }).amount)
        expect(plan.new_amount + plan.credit).toBe(2310)
      }
    })

    it("uses the line's frozen fee and GST, not today's", () => {
      const old = { ...line, fee_bps: 500, gst_bps: 1200, amount: 2352 }
      // 4 m: 800 + 40 + 100.8 = 940.8 -> ₹941.
      expect(planCutSettlement({ line: old, cut_quantity: 4, credited_so_far: 0 })).toMatchObject({ new_amount: 941, credit: 1411 })
    })

    it("counts a short-count credit already on the line: never credited twice", () => {
      // 8 m accepted (₹462 already came off), 3 m cut: 600 + 60 + 33 = ₹693.
      const short = { ...line, accepted_quantity: 8, consumed_quantity: 3 }
      expect(planCutSettlement({ line: short, cut_quantity: 3, credited_so_far: 462 })).toMatchObject({
        released_quantity: 5,
        old_amount: 1848,
        new_amount: 693,
        credit: 1155,
      })
    })

    it("never raises the bill and never credits more than is left on the line", () => {
      // Everything cut: nothing to release, nothing to credit.
      expect(planCutSettlement({ line: { ...line, consumed_quantity: 10 }, cut_quantity: 10, credited_so_far: 0 })).toMatchObject({
        released_quantity: 0,
        new_amount: 2310,
        credit: 0,
      })
      // A bad-fabric credit already took the line below the price of the cut metres.
      expect(planCutSettlement({ line, cut_quantity: 4, credited_so_far: 2000 })).toMatchObject({ old_amount: 310, new_amount: 310, credit: 0 })
      // A free replacement stays free.
      expect(planCutSettlement({ line: { ...line, amount: 0 }, cut_quantity: 4, credited_so_far: 0 })).toMatchObject({ new_amount: 0, credit: 0 })
    })

    it("an admin may state more than was logged, never less, never more than was accepted", () => {
      expect(planCutSettlement({ line, cut_quantity: 6, credited_so_far: 0 })).toMatchObject({ cut_quantity: 6, unlogged_cut_quantity: 2, released_quantity: 4 })
      expect(planCutSettlement({ line, cut_quantity: 3, credited_so_far: 0 })).toMatchObject({ refusal: expect.stringMatching(/cannot be less/) })
      expect(planCutSettlement({ line, cut_quantity: 10.5, credited_so_far: 0 })).toMatchObject({ refusal: expect.stringMatching(/no more than that/) })
      expect(planCutSettlement({ line, cut_quantity: -1, credited_so_far: 0 })).toMatchObject({ refusal: expect.any(String) })
      expect(planCutSettlement({ line, cut_quantity: Number.NaN, credited_so_far: 0 })).toMatchObject({ refusal: expect.any(String) })
    })

    it("nothing cut after all: everything is released and nothing stays billed", () => {
      expect(planCutSettlement({ line: { ...line, consumed_quantity: 0 }, cut_quantity: 0, credited_so_far: 0 })).toMatchObject({
        cut_quantity: 0,
        released_quantity: 10,
        new_amount: 0,
        credit: 2310,
      })
    })

    it("a line already settled, taken back or lapsed is refused", () => {
      for (const status of ["closed", "cancelled", "lapsed"]) {
        expect(planCutSettlement({ line: { ...line, status }, cut_quantity: 4, credited_so_far: 0 })).toMatchObject({ refusal: expect.any(String) })
      }
    })

    it("settles by itself only when the logs and the line agree on what was cut", () => {
      expect(cutSettlementDecision({ line, logs: [applied(4)], consumed_on_design: 4 })).toEqual({ action: "settle", cut_quantity: 4 })
      // Two logs, two lines of the same fabric: the totals agree.
      expect(cutSettlementDecision({ line, logs: [applied(4), applied(1.5)], consumed_on_design: 5.5 })).toEqual({ action: "settle", cut_quantity: 4 })
    })

    it("stays flagged when nothing reliable is logged", () => {
      // The line says cut, no log backs it.
      expect(cutSettlementDecision({ line, logs: [], consumed_on_design: 4 })).toMatchObject({ action: "flag" })
      // Logged but not committed, or committed but not off stock yet.
      expect(cutSettlementDecision({ line, logs: [{ is_committed: false }], consumed_on_design: 4 })).toMatchObject({ action: "flag" })
      expect(cutSettlementDecision({ line, logs: [applied(4), { is_committed: true, inventory_applied_at: null }], consumed_on_design: 4 })).toMatchObject({
        action: "flag",
      })
      // The logs took off more (or less) than came off the line.
      expect(cutSettlementDecision({ line, logs: [applied(6)], consumed_on_design: 4 })).toMatchObject({ action: "flag" })
      // Logged, but nothing came off this line.
      expect(cutSettlementDecision({ line: { ...line, consumed_quantity: 0 }, logs: [applied(4)], consumed_on_design: 0 })).toMatchObject({ action: "flag" })
      // An unpaid line is never settled on logs alone.
      expect(cutSettlementDecision({ line: { ...line, status: "awaiting_payment" }, logs: [applied(4)], consumed_on_design: 4 })).toMatchObject({
        action: "flag",
      })
    })

    it("names how the producer was paying", () => {
      expect(cutSettlementPaymentCase({ status: "active", terms: "prepaid" }, 2310)).toBe("paid")
      expect(cutSettlementPaymentCase({ status: "active", terms: "on_account" }, 0)).toBe("on_account")
      expect(cutSettlementPaymentCase({ status: "awaiting_payment", terms: "prepaid" }, 0)).toBe("unpaid")
      // On account but money has come in on the bill: it is a credit against what was paid.
      expect(cutSettlementPaymentCase({ status: "active", terms: "on_account" }, 500)).toBe("paid")
    })
  })

  describe("bad fabric after the incoming check", () => {
    const line = {
      status: "active",
      quantity: 10,
      accepted_quantity: 9,
      unit_cost: 400,
      fee_bps: 1000,
      gst_bps: 500,
      amount: 4620,
      received_at: "2026-12-21T00:00:00Z",
    }

    it("credits the failed metres in full: cost + fee + GST in proportion", () => {
      // 4 m: 1600 + 160 + 88.
      expect(planQualityFailure({ line, failed_quantity: 4, remedy: "credit", credited_so_far: 462 })).toMatchObject({
        refusal: null,
        credit: 1848,
        replacement_quantity: 0,
      })
    })

    it("never credits more than the line was billed, counting the short-count credit", () => {
      const p = planQualityFailure({ line, failed_quantity: 9, remedy: "credit", credited_so_far: 3000 })
      expect(p).toMatchObject({ refusal: null, credit: 1620 })
      expect(planQualityFailure({ line, failed_quantity: 1, remedy: "credit", credited_so_far: 4620 }).refusal).toMatch(/already been credited/)
    })

    it("a replacement is the failed quantity, at no charge, once per line, never for a replacement", () => {
      expect(planQualityFailure({ line, failed_quantity: 3, remedy: "replace", credited_so_far: 0 })).toMatchObject({
        refusal: null,
        credit: 0,
        replacement_quantity: 3,
      })
      expect(
        planQualityFailure({ line: { ...line, quality_failure_recorded: true }, failed_quantity: 3, remedy: "replace", credited_so_far: 0 }).refusal
      ).toMatch(/once per line/)
      expect(
        planQualityFailure({ line: { ...line, replaces_line_id: "pbmat_x" }, failed_quantity: 3, remedy: "credit", credited_so_far: 0 }).refusal
      ).toMatch(/already a free replacement/)
    })

    it("only after the maker's count, and never more than was accepted", () => {
      expect(planQualityFailure({ line: { ...line, received_at: null }, failed_quantity: 1, remedy: "credit", credited_so_far: 0 }).refusal).toMatch(
        /not been counted in/
      )
      expect(planQualityFailure({ line, failed_quantity: 9.5, remedy: "credit", credited_so_far: 0 }).refusal).toMatch(/Only 9 was accepted/)
    })
  })
})
