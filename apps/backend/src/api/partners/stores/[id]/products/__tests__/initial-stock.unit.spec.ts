import { initialStockInBody, stockWrites } from "../initial-stock"

describe("initialStockInBody", () => {
  it("keeps positive quantities on tracked variants and strips the field", () => {
    const { entries, problems, body } = initialStockInBody({
      title: "Stole",
      variants: [
        { title: "Ivory", manage_inventory: true, stock_quantity: 4 },
        { title: "Rust", manage_inventory: true, stock_quantity: 0 },
        { title: "Blue", manage_inventory: true },
      ],
    })
    expect(problems).toEqual([])
    expect(entries).toEqual([{ title: "Ivory", quantity: 4 }])
    expect(body.variants.map((v: any) => "stock_quantity" in v)).toEqual([false, false, false])
    expect(body.title).toBe("Stole")
  })

  it("treats blank and null as nothing", () => {
    const { entries, problems } = initialStockInBody({
      variants: [
        { title: "A", manage_inventory: true, stock_quantity: "" },
        { title: "B", manage_inventory: true, stock_quantity: null },
      ],
    })
    expect(entries).toEqual([])
    expect(problems).toEqual([])
  })

  it("refuses a fraction or a negative", () => {
    const { problems } = initialStockInBody({
      variants: [
        { title: "A", manage_inventory: true, stock_quantity: 1.5 },
        { title: "B", manage_inventory: true, stock_quantity: -2 },
      ],
    })
    expect(problems).toHaveLength(2)
  })

  it("refuses stock on an untracked variant", () => {
    const { problems, entries } = initialStockInBody({
      variants: [{ title: "A", manage_inventory: false, stock_quantity: 3 }],
    })
    expect(entries).toEqual([])
    expect(problems[0]).toMatch(/Managed inventory/)
  })

  it("refuses stock on a kit variant", () => {
    const { problems } = initialStockInBody({
      variants: [
        {
          title: "Pack",
          manage_inventory: true,
          stock_quantity: 3,
          inventory_items: [{ inventory_item_id: "iitem_1", required_quantity: 12 }],
        },
      ],
    })
    expect(problems[0]).toMatch(/kit/)
  })

  it("refuses two stocked variants with the same title", () => {
    const { problems } = initialStockInBody({
      variants: [
        { title: "A", manage_inventory: true, stock_quantity: 1 },
        { title: "A", manage_inventory: true, stock_quantity: 2 },
      ],
    })
    expect(problems[0]).toMatch(/Two variants/)
  })

  it("leaves a body without variants alone", () => {
    const body = { title: "x" }
    expect(initialStockInBody(body).body).toBe(body)
  })
})

describe("stockWrites", () => {
  const created = [
    { title: "Ivory", manage_inventory: true, inventory_items: [{ inventory_item_id: "iitem_iv", required_quantity: 1 }] },
    { title: "Pack", manage_inventory: true, inventory_items: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }] },
    { title: "Free", manage_inventory: false, inventory_items: [] },
  ]

  it("puts the quantity on the variant's own item", () => {
    expect(stockWrites([{ title: "Ivory", quantity: 4 }], created)).toEqual([
      { inventory_item_id: "iitem_iv", quantity: 4 },
    ])
  })

  it("never writes on a kit item or an untracked variant", () => {
    expect(
      stockWrites(
        [
          { title: "Pack", quantity: 2 },
          { title: "Free", quantity: 2 },
          { title: "Missing", quantity: 2 },
        ],
        created
      )
    ).toEqual([])
  })

  it("reads the item id from the graph shape too", () => {
    expect(
      stockWrites(
        [{ title: "X", quantity: 1 }],
        [{ title: "X", manage_inventory: true, inventory_items: [{ required_quantity: 1, inventory: { id: "iitem_x" } }] }]
      )
    ).toEqual([{ inventory_item_id: "iitem_x", quantity: 1 }])
  })
})
