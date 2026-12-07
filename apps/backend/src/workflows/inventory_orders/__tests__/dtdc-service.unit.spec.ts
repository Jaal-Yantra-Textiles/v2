import { DTDC_INVENTORY_DEFAULT_SERVICE, dtdcInventoryService, pickDtdcService } from "../lib/dtdc-service"

describe("pickDtdcService", () => {
  it("books DTDC inventory shipments on B2C SMART EXPRESS by default", () => {
    expect(pickDtdcService({ carrier: "dtdc", service: DTDC_INVENTORY_DEFAULT_SERVICE })).toBe("B2C SMART EXPRESS")
    expect(pickDtdcService({ carrier: "DTDC", service: dtdcInventoryService(undefined) })).toBe("B2C SMART EXPRESS")
  })
  it("leaves other carriers and explicit choices alone", () => {
    expect(pickDtdcService({ carrier: "delhivery" })).toBeUndefined()
    expect(pickDtdcService({ carrier: "shiprocket", preferred: 42 })).toBe(42)
    expect(pickDtdcService({ carrier: "dtdc", preferred: "B2C PRIORITY" })).toBe("B2C PRIORITY")
  })
  it("env can override the service", () => {
    expect(dtdcInventoryService("B2C GROUND ECONOMY")).toBe("B2C GROUND ECONOMY")
    expect(dtdcInventoryService("  ")).toBe("B2C SMART EXPRESS")
  })
})
