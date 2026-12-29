import { PARTNER_MCP_TOOLS } from "../../../api/partners/mcp/lib/registry"
import { PARTNER_OPEN_WORLD_TOOLS } from "../../../api/partners/mcp/lib/open-world"
import { ADMIN_MCP_TOOLS } from "../../../api/admin/mcp/lib/registry"
import { STORE_MCP_TOOLS } from "../../../api/mcp/lib/registry"
import { slimProducts, slimRegions } from "../../../api/mcp/lib/slim"
import {
  PARTNER_DIRECTORY_WITHHELD,
  buildToolInputSchema,
  isMcpDirectoryMode,
  isWithheldInDirectory,
  mcpToolAnnotations,
  mcpToolTitle,
  type McpToolDef,
} from ".."
import { mergeShipmentLabels } from "../../shipment-labels"

/**
 * What the Claude and ChatGPT directories check before a server is listed:
 * every tool has a title and all three hints as real booleans, and a name of 64
 * characters or fewer. A server is refused for one tool that misses.
 */
const partner = new Map(PARTNER_MCP_TOOLS.map((t) => [t.name, t]))
const hints = (name: string) =>
  mcpToolAnnotations(partner.get(name)!, PARTNER_OPEN_WORLD_TOOLS)

describe("tool titles and hints", () => {
  const all = [
    ...PARTNER_MCP_TOOLS,
    ...(STORE_MCP_TOOLS as unknown as McpToolDef[]),
    ...ADMIN_MCP_TOOLS,
  ]

  it("every tool has a title, three boolean hints and a short enough name", () => {
    const bad = all
      .filter((t) => {
        const a = mcpToolAnnotations(t, PARTNER_OPEN_WORLD_TOOLS)
        return (
          !a.title.trim() ||
          t.name.length > 64 ||
          [a.readOnlyHint, a.destructiveHint, a.openWorldHint].some(
            (h) => typeof h !== "boolean"
          )
        )
      })
      .map((t) => t.name)
    expect(all.length).toBeGreaterThan(300)
    expect(bad).toEqual([])
  })

  it("a tool that writes is never called read-only, and a read is never destructive", () => {
    const wrong = all
      .filter((t) => {
        const a = mcpToolAnnotations(t)
        const writes = !!t.write || t.method === "DELETE"
        return a.readOnlyHint === writes || (!writes && a.destructiveHint)
      })
      .map((t) => t.name)
    expect(wrong).toEqual([])
  })

  it("reads the row the way a person would", () => {
    expect(hints("list_orders")).toEqual({
      title: "List orders",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    })
    expect(hints("create_design")).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(hints("update_design").destructiveHint).toBe(true)
    expect(hints("delete_reservation").destructiveHint).toBe(true)
    expect(hints("book_order_label")).toMatchObject({ destructiveHint: true, openWorldHint: true })
    expect(mcpToolTitle("list_missing_hs_codes")).toBe("List missing HS codes")
    expect(mcpToolTitle("get_jyt_balance")).toBe("Get JYT balance")
  })

  it("names only real tools as open-world or withheld", () => {
    const gone = [
      ...PARTNER_OPEN_WORLD_TOOLS,
      ...Object.keys(PARTNER_DIRECTORY_WITHHELD),
    ].filter((n) => !partner.has(n))
    expect(gone).toEqual([])
  })
})

describe("directory mode", () => {
  const prev = process.env.MCP_DIRECTORY_MODE
  afterEach(() => {
    if (prev === undefined) delete process.env.MCP_DIRECTORY_MODE
    else process.env.MCP_DIRECTORY_MODE = prev
  })

  it("is off unless switched on", () => {
    delete process.env.MCP_DIRECTORY_MODE
    expect(isMcpDirectoryMode()).toBe(false)
    process.env.MCP_DIRECTORY_MODE = "true"
    expect(isMcpDirectoryMode()).toBe(true)
  })

  it("withholds money, government IDs and dedicated-store tools, and keeps everyday work", () => {
    for (const n of ["refund_payment", "add_person_from_id_card", "production_pay_bill"])
      expect({ n, withheld: isWithheldInDirectory(n) }).toEqual({ n, withheld: true })
    for (const n of ["list_orders", "book_order_label", "create_design", "list_recipes"])
      expect({ n, withheld: isWithheldInDirectory(n) }).toEqual({ n, withheld: false })
  })

  it("no tool that is offered asks for an ID number, a password or a card", () => {
    const asks = PARTNER_MCP_TOOLS.filter((t) => !isWithheldInDirectory(t.name))
      .filter((t) =>
        /aadhaar|passport_|"password|card_number|cvv|api_key|secret/i.test(
          JSON.stringify(t.inputSchema)
        )
      )
      .map((t) => t.name)
    expect(asks).toEqual([])
  })

  it("leaves `context` out only when asked", () => {
    const def = partner.get("list_orders")!
    expect(buildToolInputSchema(def).properties.context).toBeDefined()
    expect(
      buildToolInputSchema(def, { omitContext: true }).properties.context
    ).toBeUndefined()
  })
})

describe("short store answers", () => {
  const data = {
    count: 1,
    offset: 0,
    limit: 20,
    products: [
      {
        id: "prod_1",
        title: "Indigo stole",
        handle: "indigo-stole",
        description: "x".repeat(900),
        images: [{ url: "https://example.test/a.jpg" }],
        options: [{ title: "Size", values: [{ value: "One", id: "o" }] }],
        variants: [
          { id: "variant_1", title: "One", calculated_price: { calculated_amount: 40, currency_code: "eur" } },
        ],
      },
    ],
  }

  it("keeps the price and cuts the rest", () => {
    const out: any = slimProducts(data, {})
    expect(out.products[0].variants[0]).toMatchObject({ price: 40, currency_code: "eur" })
    expect(out.products[0].description.length).toBeLessThan(300)
    expect(out.products[0].images).toBeUndefined()
    expect(out.count).toBe(1)
  })

  it("gives the route's own answer when `fields` is chosen, or on an odd shape", () => {
    expect(slimProducts(data, { fields: "id" })).toBe(data)
    expect(slimRegions({ message: "x" }, {})).toEqual({ message: "x" })
  })
})

describe("labels when an order is marked shipped", () => {
  const stored = [
    { id: "flabel_1", tracking_number: "AWB1", tracking_url: "https://t.test/1", label_url: "" },
  ]

  it("keeps the courier's label when none is given", () => {
    expect(mergeShipmentLabels(stored, {})).toEqual([
      { id: "flabel_1", tracking_number: "AWB1", tracking_url: "https://t.test/1", label_url: "#" },
    ])
  })

  it("adds a plain number, and does not repeat one we hold", () => {
    const out = mergeShipmentLabels(stored, { tracking_numbers: ["AWB1", "AWB2"] })
    expect(out.map((l) => [l.id, l.tracking_number])).toEqual([
      ["flabel_1", "AWB1"],
      [undefined, "AWB2"],
    ])
  })

  it("takes a link given for a number we hold, and ignores empty rows", () => {
    const out = mergeShipmentLabels(stored, {
      labels: [{ tracking_number: "AWB1", label_url: "https://t.test/l.pdf" }, {}],
    })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ id: "flabel_1", tracking_url: "https://t.test/1", label_url: "https://t.test/l.pdf" })
  })
})
