import {
  assertPartnerStoreDefaults,
  changedDefault,
  STORE_DEFAULT_MESSAGES,
} from "../partner-store-defaults"
import { makeGraph, STORE_A } from "./partner-store-defaults.fixture"

jest.mock("../../links/partner-region", () => ({
  __esModule: true,
  default: { entryPoint: "partner_region" },
}))
jest.mock("../../links/partner-stock-location", () => ({
  __esModule: true,
  default: { entryPoint: "partner_stock_location" },
}))

const graph = makeGraph()
const container = { resolve: () => ({ graph }) } as any

const check = (update: Record<string, unknown>, store: Record<string, any> = STORE_A) =>
  assertPartnerStoreDefaults(container, { partnerId: "partner_a", store: store as any, update })

const refused = (message: string) => ({ type: "not_found", message })

beforeEach(() => graph.mockClear())

describe("changedDefault", () => {
  it("is undefined when the field is absent or the same", () => {
    expect(changedDefault("a", undefined)).toBeUndefined()
    expect(changedDefault("a", "a")).toBeUndefined()
    expect(changedDefault(null, null)).toBeUndefined()
    expect(changedDefault(undefined, null)).toBeUndefined()
  })

  it("is the new value when it differs", () => {
    expect(changedDefault("a", "b")).toBe("b")
    expect(changedDefault("a", null)).toBeNull()
    expect(changedDefault(null, "b")).toBe("b")
  })
})

describe("a store update that leaves the defaults alone", () => {
  it("passes with no default fields, without reading anything", async () => {
    await expect(check({ name: "New name" })).resolves.toBeUndefined()
    expect(graph).not.toHaveBeenCalled()
  })

  it("passes when all three are sent back unchanged, as the portal's form does", async () => {
    await expect(
      check({
        default_sales_channel_id: "sc_a",
        default_region_id: "reg_a",
        default_location_id: "loc_a",
      })
    ).resolves.toBeUndefined()
    expect(graph).not.toHaveBeenCalled()
  })
})

describe("default_sales_channel_id", () => {
  const message = STORE_DEFAULT_MESSAGES.sales_channel

  it.each(["sc_b", "sc_admin", "sc_missing", "sc_a_spare", ""])(
    "refuses %p when the store already has its channel",
    async (id) => {
      await expect(check({ default_sales_channel_id: id })).rejects.toMatchObject(refused(message))
    }
  )

  it("refuses removing the channel", async () => {
    await expect(check({ default_sales_channel_id: null })).rejects.toMatchObject({
      type: "not_allowed",
      message: STORE_DEFAULT_MESSAGES.clear_sales_channel,
    })
  })

  describe("on a store with no channel", () => {
    const bare = { ...STORE_A, default_sales_channel_id: null }

    it("accepts the channel store setup made for this partner", async () => {
      await expect(check({ default_sales_channel_id: "sc_a_spare" }, bare)).resolves.toBeUndefined()
    })

    it.each(["sc_b", "sc_b_spare", "sc_admin", "sc_missing", "sc_a_taken"])("refuses %p", async (id) => {
      await expect(check({ default_sales_channel_id: id }, bare)).rejects.toMatchObject(
        refused(message)
      )
    })

    it("passes null, which changes nothing", async () => {
      await expect(check({ default_sales_channel_id: null }, bare)).resolves.toBeUndefined()
    })
  })
})

describe("default_region_id", () => {
  const message = STORE_DEFAULT_MESSAGES.region

  it.each(["reg_a2", "reg_shared"])("accepts %p, a region linked to the partner", async (id) => {
    await expect(check({ default_region_id: id })).resolves.toBeUndefined()
  })

  it("accepts null", async () => {
    await expect(check({ default_region_id: null })).resolves.toBeUndefined()
  })

  it.each(["reg_b", "reg_missing", "reg_gone", ""])("refuses %p", async (id) => {
    await expect(check({ default_region_id: id })).rejects.toMatchObject(refused(message))
  })
})

describe("default_location_id", () => {
  const message = STORE_DEFAULT_MESSAGES.location

  it.each(["loc_a2", "loc_a_linked"])("accepts %p, a location of the partner's", async (id) => {
    await expect(check({ default_location_id: id })).resolves.toBeUndefined()
  })

  it.each(["loc_b", "loc_b_linked", "loc_supplier", "loc_orphan", "loc_missing", ""])(
    "refuses %p",
    async (id) => {
      await expect(check({ default_location_id: id })).rejects.toMatchObject(refused(message))
    }
  )

  it("refuses a channel-attached location when the store has no channel", async () => {
    const bare = { ...STORE_A, default_sales_channel_id: null }
    await expect(check({ default_location_id: "loc_a2" }, bare)).rejects.toMatchObject(
      refused(message)
    )
  })

  it("refuses removing the location", async () => {
    await expect(check({ default_location_id: null })).rejects.toMatchObject({
      type: "not_allowed",
      message: STORE_DEFAULT_MESSAGES.clear_location,
    })
  })
})

it("gives a missing id and another partner's id the same answer", async () => {
  const answers = await Promise.all(
    [
      { default_region_id: "reg_b" },
      { default_region_id: "reg_missing" },
      { default_location_id: "loc_b" },
      { default_location_id: "loc_missing" },
    ].map((update) => check(update).catch((e) => `${e.type}:${e.message}`))
  )
  expect(answers[0]).toBe(answers[1])
  expect(answers[2]).toBe(answers[3])
})
