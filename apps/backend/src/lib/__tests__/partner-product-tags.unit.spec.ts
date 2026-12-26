import fs from "fs"
import path from "path"

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductTagsWorkflow, deleteProductTagsWorkflow } from "@medusajs/medusa/core-flows"

import { PartnerCreateProductTagReq } from "../../api/partners/product-tags/validators"
import {
  addTagToStore,
  listStoreTagIds,
  listStoreTags,
  parseTagListParams,
  TAG_LIST_DEFAULT_LIMIT,
  TAG_LIST_MAX_LIMIT,
  unionTagIds,
} from "../partner-product-tags"

jest.mock("@medusajs/medusa/core-flows", () => ({
  createProductTagsWorkflow: jest.fn(),
  deleteProductTagsWorkflow: jest.fn(),
}))

/**
 * A partner's tags are the ones linked to their store plus the ones on their
 * own products — never the platform list. The fixture: store A has `ptag_linen`
 * linked and `ptag_old` on one of its products; `ptag_theirs` belongs to
 * another store entirely.
 */
const TAGS = [
  { id: "ptag_linen", value: "linen" },
  { id: "ptag_old", value: "handloom" },
  { id: "ptag_theirs", value: "secret-drop" },
]
const asList = (v: unknown) => (Array.isArray(v) ? v : [v])

const world = (opts: { linked?: string[]; linkFails?: boolean } = {}) => {
  const linked = new Set(opts.linked ?? ["ptag_linen"])
  const tags = [...TAGS]
  const graph = jest.fn(async ({ entity, filters, pagination }: any) => {
    if (entity === "stores") {
      return {
        data: filters.id === "store_a" ? [{ id: "store_a", product_tags: [...linked].map((id) => ({ id })) }] : [],
      }
    }
    if (entity === "product_sales_channel") {
      return { data: filters.sales_channel_id === "sc_a" ? [{ product_id: "prod_a" }] : [] }
    }
    if (entity === "product") {
      return { data: asList(filters.id).includes("prod_a") ? [{ id: "prod_a", tags: [{ id: "ptag_old" }] }] : [] }
    }
    if (entity === "product_tag") {
      let rows = tags
      if (filters.id !== undefined) rows = rows.filter((t) => asList(filters.id).includes(t.id))
      if (filters.value !== undefined) rows = rows.filter((t) => t.value === filters.value)
      if (filters.q) rows = rows.filter((t) => t.value.includes(filters.q))
      const count = rows.length
      if (pagination) rows = rows.slice(pagination.skip, pagination.skip + pagination.take)
      return { data: rows, metadata: { count } }
    }
    throw new Error(`unexpected entity ${entity}`)
  })
  const link = {
    create: jest.fn(async () => {
      if (opts.linkFails) throw new Error("link write failed")
    }),
  }
  const container = {
    resolve: (key: string) => (key === ContainerRegistrationKeys.LINK ? link : { graph }),
  } as any
  return { graph, link, container, tags }
}

const store = { id: "store_a", default_sales_channel_id: "sc_a" }
const tagReads = (graph: jest.Mock) =>
  graph.mock.calls.map((c) => c[0]).filter((a: any) => a.entity === "product_tag")

const createRun = jest.fn()
const deleteRun = jest.fn()

beforeEach(() => {
  createRun.mockReset()
  createRun.mockImplementation(async ({ input }: any) => ({
    result: [{ id: "ptag_new", value: input.product_tags[0].value }],
  }))
  deleteRun.mockReset()
  deleteRun.mockResolvedValue({})
  ;(createProductTagsWorkflow as unknown as jest.Mock).mockReturnValue({ run: createRun })
  ;(deleteProductTagsWorkflow as unknown as jest.Mock).mockReturnValue({ run: deleteRun })
})

describe("parseTagListParams", () => {
  it("defaults, and reads q / limit / offset", () => {
    expect(parseTagListParams(undefined)).toEqual({
      limit: TAG_LIST_DEFAULT_LIMIT,
      offset: 0,
      order: { value: "ASC" },
    })
    expect(parseTagListParams({ q: " lin ", limit: "10", offset: "20" })).toEqual({
      q: "lin",
      limit: 10,
      offset: 20,
      order: { value: "ASC" },
    })
  })

  it("bounds the page size and ignores junk", () => {
    expect(parseTagListParams({ limit: "100000" }).limit).toBe(TAG_LIST_MAX_LIMIT)
    expect(parseTagListParams({ limit: "0" }).limit).toBe(1)
    expect(parseTagListParams({ limit: "abc", offset: "-5" })).toMatchObject({
      limit: TAG_LIST_DEFAULT_LIMIT,
      offset: 0,
    })
  })

  it("orders only by a known field", () => {
    expect(parseTagListParams({ order: "-created_at" }).order).toEqual({ created_at: "DESC" })
    expect(parseTagListParams({ order: "metadata" }).order).toEqual({ value: "ASC" })
  })
})

describe("unionTagIds", () => {
  it("merges both sources without blanks or repeats", () => {
    expect(unionTagIds(["a", "b", null], ["b", "c", undefined])).toEqual(["a", "b", "c"])
  })
})

describe("listStoreTags", () => {
  it("returns the linked tags and the tags on the store's products — not anyone else's", async () => {
    const { container } = world()

    expect((await listStoreTagIds(container, store)).sort()).toEqual(["ptag_linen", "ptag_old"])

    const out = await listStoreTags(container, store, {})
    expect(out.product_tags.map((t) => t.id).sort()).toEqual(["ptag_linen", "ptag_old"])
    expect(out.count).toBe(2)
  })

  it("always narrows the tag read to the store's ids", async () => {
    const { graph, container } = world()
    await listStoreTags(container, store, { q: "secret" })

    const reads = tagReads(graph)
    expect(reads).toHaveLength(1)
    expect([...reads[0].filters.id].sort()).toEqual(["ptag_linen", "ptag_old"])
  })

  it("a search cannot reach a tag outside the store", async () => {
    const { container } = world()
    const out = await listStoreTags(container, store, { q: "secret" })
    expect(out).toMatchObject({ product_tags: [], count: 0 })
  })

  it("honours q, limit and offset, and reports the full count", async () => {
    const { graph, container } = world()

    const page = await listStoreTags(container, store, { limit: "1", offset: "1", order: "value" })
    expect(page.product_tags.map((t) => t.value)).toEqual(["handloom"])
    expect(page).toMatchObject({ count: 2, limit: 1, offset: 1 })
    expect(tagReads(graph)[0].pagination).toEqual({ skip: 1, take: 1, order: { value: "ASC" } })

    const searched = await listStoreTags(container, store, { q: "hand" })
    expect(searched.product_tags.map((t) => t.id)).toEqual(["ptag_old"])
    expect(searched.count).toBe(1)
  })

  it("a store with no tags gets an empty page WITHOUT reading the tag table", async () => {
    const { graph, container } = world({ linked: [] })
    const out = await listStoreTags(container, { id: "store_a", default_sales_channel_id: null }, {})

    expect(out).toEqual({ product_tags: [], count: 0, limit: TAG_LIST_DEFAULT_LIMIT, offset: 0 })
    expect(tagReads(graph)).toHaveLength(0)
  })
})

describe("addTagToStore", () => {
  it("creates a new tag, then links it to the store", async () => {
    const { link, container } = world()

    const tag = await addTagToStore(container, store, "  block-print ")

    expect(createRun).toHaveBeenCalledWith({ input: { product_tags: [{ value: "block-print" }] } })
    expect(link.create).toHaveBeenCalledWith({
      store: { store_id: "store_a" },
      product: { product_tag_id: "ptag_new" },
    })
    expect(tag).toMatchObject({ id: "ptag_new", value: "block-print" })
  })

  it("links an existing tag with that value instead of creating a second one", async () => {
    const { link, container } = world()

    const tag = await addTagToStore(container, store, "secret-drop")

    expect(createRun).not.toHaveBeenCalled()
    expect(link.create).toHaveBeenCalledWith({
      store: { store_id: "store_a" },
      product: { product_tag_id: "ptag_theirs" },
    })
    expect(tag.id).toBe("ptag_theirs")
  })

  it("does nothing more when the tag is already linked to the store", async () => {
    const { link, container } = world()

    const tag = await addTagToStore(container, store, "linen")

    expect(createRun).not.toHaveBeenCalled()
    expect(link.create).not.toHaveBeenCalled()
    expect(tag.id).toBe("ptag_linen")
  })

  it("removes a tag it just created when the link cannot be written", async () => {
    const { container } = world({ linkFails: true })

    await expect(addTagToStore(container, store, "block-print")).rejects.toThrow("link write failed")
    expect(deleteRun).toHaveBeenCalledWith({ input: { ids: ["ptag_new"] } })
  })

  it("never removes a tag that already existed when the link cannot be written", async () => {
    const { container } = world({ linkFails: true })

    await expect(addTagToStore(container, store, "secret-drop")).rejects.toThrow("link write failed")
    expect(deleteRun).not.toHaveBeenCalled()
  })

  it("falls back to the existing tag when a create loses a race", async () => {
    const { link, container, tags } = world()
    createRun.mockImplementation(async () => {
      tags.push({ id: "ptag_raced", value: "block-print" })
      throw new Error("duplicate value")
    })

    const tag = await addTagToStore(container, store, "block-print")

    expect(tag.id).toBe("ptag_raced")
    expect(link.create).toHaveBeenCalledTimes(1)
    expect(deleteRun).not.toHaveBeenCalled()
  })

  it("refuses an empty value", async () => {
    const { container } = world()
    await expect(addTagToStore(container, store, "   ")).rejects.toMatchObject({ type: "invalid_data" })
  })
})

describe("POST /partners/product-tags wiring", () => {
  it("the body must carry a non-empty value", () => {
    expect(PartnerCreateProductTagReq.safeParse({ value: "linen" }).success).toBe(true)
    expect(PartnerCreateProductTagReq.safeParse({ value: "   " }).success).toBe(false)
    expect(PartnerCreateProductTagReq.safeParse({}).success).toBe(false)
    expect(PartnerCreateProductTagReq.parse({ value: " linen ", metadata: { a: 1 } })).toEqual({ value: "linen" })
  })

  it("is registered with partner sign-in and the body validator", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "../../api/middlewares.ts"), "utf8")
    const entries = source
      .split(/\n    \{\n/)
      .filter((block) => block.startsWith('      matcher: "/partners/product-tags",'))
    const post = entries.find((block) => block.includes('method: "POST"'))

    expect(entries).toHaveLength(2)
    expect(post).toBeDefined()
    expect(post).toContain("createCorsPartnerMiddleware()")
    expect(post).toContain('authenticate("partner", ["session", "bearer"])')
    expect(post).toContain("validateAndTransformBody(wrapSchema(PartnerCreateProductTagReq))")
  })
})
