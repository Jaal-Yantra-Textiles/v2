/**
 * A small world for the store-default specs: partner A (store_a) and partner B
 * (store_b), and a `query.graph` that honours the filters it is given.
 */
const asList = (v: unknown) => (Array.isArray(v) ? v : [v])
const matches = (row: Record<string, any>, filters: Record<string, any> = {}) =>
  Object.entries(filters).every(([key, value]) => asList(value).includes(row[key]))

export const STORE_A = {
  id: "store_a",
  default_sales_channel_id: "sc_a",
  default_region_id: "reg_a",
  default_location_id: "loc_a",
}

const marker = (partnerId: string) => ({ created_by: "partner_store", partner_id: partnerId })

export const WORLD = {
  sales_channels: [
    { id: "sc_a", metadata: marker("partner_a") },
    { id: "sc_a_spare", metadata: marker("partner_a") },
    { id: "sc_a_taken", metadata: marker("partner_a") },
    { id: "sc_b", metadata: marker("partner_b") },
    { id: "sc_b_spare", metadata: marker("partner_b") },
    { id: "sc_admin", metadata: null },
  ],
  stores: [
    STORE_A,
    { id: "store_b", default_sales_channel_id: "sc_b" },
    { id: "store_x", default_sales_channel_id: "sc_a_taken" },
  ],
  region: [{ id: "reg_a" }, { id: "reg_a2" }, { id: "reg_b" }, { id: "reg_shared" }],
  partner_region: [
    { partner_id: "partner_a", region_id: "reg_a" },
    { partner_id: "partner_a", region_id: "reg_a2" },
    { partner_id: "partner_a", region_id: "reg_shared" },
    { partner_id: "partner_a", region_id: "reg_gone" },
    { partner_id: "partner_b", region_id: "reg_shared" },
    { partner_id: "partner_b", region_id: "reg_b" },
  ],
  stock_locations: [
    { id: "loc_a", metadata: null, sales_channels: [{ id: "sc_a" }] },
    { id: "loc_a2", metadata: null, sales_channels: [{ id: "sc_a" }] },
    { id: "loc_a_linked", metadata: null, sales_channels: [] },
    { id: "loc_b", metadata: null, sales_channels: [{ id: "sc_b" }] },
    { id: "loc_b_linked", metadata: null, sales_channels: [{ id: "sc_a" }] },
    {
      id: "loc_supplier",
      metadata: { dropship_supplier_partner_id: "partner_b" },
      sales_channels: [{ id: "sc_a" }],
    },
    { id: "loc_orphan", metadata: null, sales_channels: [] },
  ],
  partner_stock_location: [
    { partner_id: "partner_a", stock_location_id: "loc_a_linked" },
    { partner_id: "partner_b", stock_location_id: "loc_b_linked" },
  ],
} as Record<string, Array<Record<string, any>>>

export const makeGraph = () =>
  jest.fn(async ({ entity, filters }: any) => {
    const rows = WORLD[entity]
    if (!rows) throw new Error(`unexpected entity ${entity}`)
    return { data: rows.filter((row) => matches(row, filters)) }
  })
