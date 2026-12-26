import {
  assertOwnChannelChange,
  assertPartnerCanManageApiKey,
  assertPartnerCanReadApiKey,
  canManageApiKey,
  canReadApiKey,
  foreignChannelIds,
  listApiKeysForChannels,
  listPartnerSalesChannelIds,
} from "../partner-api-keys"

/**
 * Who may see and who may change a storefront key. The fixture: partner A owns
 * `sc_a`, partner B owns `sc_b`; one key is A's alone, one is B's alone, one
 * carries both.
 */
const KEYS = [
  { id: "apk_a", type: "publishable", sales_channels: [{ id: "sc_a" }] },
  { id: "apk_b", type: "publishable", sales_channels: [{ id: "sc_b" }] },
  { id: "apk_shared", type: "publishable", sales_channels: [{ id: "sc_a" }, { id: "sc_b" }] },
  { id: "apk_empty", type: "publishable", sales_channels: [] },
  { id: "apk_secret", type: "secret", sales_channels: [] },
]
const PARTNERS: Record<string, any> = {
  partner_a: { id: "partner_a", stores: [{ id: "store_a", default_sales_channel_id: "sc_a" }] },
  partner_b: { id: "partner_b", stores: [{ id: "store_b", default_sales_channel_id: "sc_b" }] },
  partner_none: { id: "partner_none", stores: [{ id: "store_n", default_sales_channel_id: null }] },
}
const asList = (v: unknown) => (Array.isArray(v) ? v : [v])

const world = () => {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "partners") {
      return { data: PARTNERS[filters.id] ? [PARTNERS[filters.id]] : [] }
    }
    if (entity === "publishable_api_key_sales_channel") {
      const wanted = asList(filters.sales_channel_id)
      return {
        data: KEYS.flatMap((k) =>
          k.sales_channels
            .filter((c) => wanted.includes(c.id))
            .map((c) => ({ publishable_key_id: k.id, sales_channel_id: c.id }))
        ),
      }
    }
    if (entity === "api_keys") {
      return {
        data: KEYS.filter(
          (k) => asList(filters.id).includes(k.id) && (!filters.type || k.type === filters.type)
        ),
      }
    }
    throw new Error(`unexpected entity ${entity}`)
  })
  return { graph, container: { resolve: () => ({ graph }) } as any }
}

describe("canReadApiKey / canManageApiKey", () => {
  const [mine, theirs, shared, empty] = KEYS

  it("a key on only the partner's channel can be read and changed", () => {
    expect(canReadApiKey(mine, ["sc_a"])).toBe(true)
    expect(canManageApiKey(mine, ["sc_a"])).toBe(true)
  })

  it("a key that also carries someone else's channel can be read but NOT changed", () => {
    expect(canReadApiKey(shared, ["sc_a"])).toBe(true)
    expect(canManageApiKey(shared, ["sc_a"])).toBe(false)
  })

  it("a key with none of the partner's channels can be neither read nor changed", () => {
    expect(canReadApiKey(theirs, ["sc_a"])).toBe(false)
    expect(canManageApiKey(theirs, ["sc_a"])).toBe(false)
  })

  it("a key with no channels, or a partner with no channels, gets nothing", () => {
    expect(canReadApiKey(empty, ["sc_a"])).toBe(false)
    expect(canManageApiKey(empty, ["sc_a"])).toBe(false)
    expect(canReadApiKey(mine, [])).toBe(false)
    expect(canManageApiKey(mine, [])).toBe(false)
  })

  it("a partner with two stores can change a key that spans both", () => {
    expect(canManageApiKey(shared, ["sc_a", "sc_b"])).toBe(true)
  })
})

describe("assertOwnChannelChange", () => {
  it("accepts a change that names only the partner's channels", () => {
    expect(() => assertOwnChannelChange({ add: ["sc_a"], remove: ["sc_a"] }, ["sc_a"])).not.toThrow()
    expect(() => assertOwnChannelChange({}, ["sc_a"])).not.toThrow()
  })

  it("refuses adding a channel that is not the partner's", () => {
    expect(() => assertOwnChannelChange({ add: ["sc_a", "sc_b"] }, ["sc_a"])).toThrow(
      "Sales channel not found: sc_b"
    )
  })

  it("refuses REMOVING a channel that is not the partner's", () => {
    expect(() => assertOwnChannelChange({ remove: ["sc_b"] }, ["sc_a"])).toThrow(
      "Sales channel not found: sc_b"
    )
  })

  it("lists each foreign id once", () => {
    expect(foreignChannelIds(["sc_b", "sc_b", "sc_a", null, "sc_c"], ["sc_a"])).toEqual(["sc_b", "sc_c"])
  })
})

describe("listPartnerSalesChannelIds", () => {
  it("returns the default channel of each of the partner's stores", async () => {
    const { container } = world()
    expect(await listPartnerSalesChannelIds(container, "partner_a")).toEqual(["sc_a"])
    expect(await listPartnerSalesChannelIds(container, "partner_none")).toEqual([])
    expect(await listPartnerSalesChannelIds(container, "partner_ghost")).toEqual([])
  })
})

describe("listApiKeysForChannels", () => {
  it("returns the keys on the partner's channels and no others", async () => {
    const { container } = world()
    const keys = await listApiKeysForChannels(container, ["sc_a"])
    expect(keys.map((k) => k.id).sort()).toEqual(["apk_a", "apk_shared"])
  })

  it("asks for keys by id, never for every key", async () => {
    const { graph, container } = world()
    await listApiKeysForChannels(container, ["sc_a"])

    const keyReads = graph.mock.calls.map((c) => c[0]).filter((a: any) => a.entity === "api_keys")
    expect(keyReads).toHaveLength(1)
    expect(keyReads[0].filters.id).toEqual(["apk_a", "apk_shared"])
  })

  it("reads nothing for a partner with no channel", async () => {
    const { graph, container } = world()
    expect(await listApiKeysForChannels(container, [])).toEqual([])
    expect(graph).not.toHaveBeenCalled()
  })
})

describe("assertPartnerCanReadApiKey", () => {
  it("returns an own key and a shared key", async () => {
    const { container } = world()
    expect((await assertPartnerCanReadApiKey(container, "partner_a", "apk_a")).apiKey.id).toBe("apk_a")
    expect((await assertPartnerCanReadApiKey(container, "partner_a", "apk_shared")).apiKey.id).toBe(
      "apk_shared"
    )
  })

  it("answers NOT_FOUND alike for someone else's key and a key that does not exist", async () => {
    const { container } = world()
    await expect(assertPartnerCanReadApiKey(container, "partner_a", "apk_b")).rejects.toMatchObject({
      type: "not_found",
      message: "API key apk_b not found",
    })
    await expect(assertPartnerCanReadApiKey(container, "partner_a", "apk_ghost")).rejects.toMatchObject({
      type: "not_found",
      message: "API key apk_ghost not found",
    })
  })

  it("answers NOT_FOUND for a partner with no channel, and for a secret key", async () => {
    const { container } = world()
    await expect(assertPartnerCanReadApiKey(container, "partner_none", "apk_a")).rejects.toMatchObject({
      type: "not_found",
    })
    await expect(assertPartnerCanReadApiKey(container, "partner_a", "apk_secret")).rejects.toMatchObject({
      type: "not_found",
    })
  })
})

describe("assertPartnerCanManageApiKey", () => {
  it("lets a partner change a key that is theirs alone", async () => {
    const { container } = world()
    const { apiKey, ownChannelIds } = await assertPartnerCanManageApiKey(container, "partner_a", "apk_a")
    expect(apiKey.id).toBe("apk_a")
    expect(ownChannelIds).toEqual(["sc_a"])
  })

  it("refuses a shared key for BOTH partners on it", async () => {
    const { container } = world()
    await expect(assertPartnerCanManageApiKey(container, "partner_a", "apk_shared")).rejects.toMatchObject({
      type: "not_allowed",
    })
    await expect(assertPartnerCanManageApiKey(container, "partner_b", "apk_shared")).rejects.toMatchObject({
      type: "not_allowed",
    })
  })

  it("answers NOT_FOUND for a key the partner cannot even see", async () => {
    const { container } = world()
    await expect(assertPartnerCanManageApiKey(container, "partner_a", "apk_b")).rejects.toMatchObject({
      type: "not_found",
    })
  })
})
