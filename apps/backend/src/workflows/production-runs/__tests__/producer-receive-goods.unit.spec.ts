import { producerOnRun } from "../../../lib/producer-run-access"
import { assertProducerMayReceive } from "../producer-receive-goods"

describe("the producer's receipt of a maker's pieces", () => {
  const transfer = { id: "gtrf_1", production_run_id: "run_1", to_location_id: "sloc_home" }

  it("only a transfer of this run, coming to one of the producer's warehouses", () => {
    expect(() => assertProducerMayReceive(transfer, "run_1", "gtrf_1", ["sloc_home"])).not.toThrow()
    expect(() => assertProducerMayReceive(transfer, "run_2", "gtrf_1", ["sloc_home"])).toThrow(/not found/)
    expect(() => assertProducerMayReceive(null, "run_1", "gtrf_1", ["sloc_home"])).toThrow(/not found/)
    // Going to the next maker, a JYT warehouse, or a customer: received there.
    expect(() => assertProducerMayReceive(transfer, "run_1", "gtrf_1", ["sloc_other"])).toThrow(/not coming to one of your warehouses/)
    expect(() => assertProducerMayReceive({ ...transfer, to_location_id: null }, "run_1", "gtrf_1", ["sloc_home"])).toThrow(
      /not coming to one of your warehouses/
    )
  })

  it("the producer recorded on a maker's run", () => {
    expect(producerOnRun({ metadata: { producer_partner_id: "p_1" } })).toBe("p_1")
    expect(producerOnRun({ metadata: {} })).toBeNull()
    expect(producerOnRun(null)).toBeNull()
  })
})
