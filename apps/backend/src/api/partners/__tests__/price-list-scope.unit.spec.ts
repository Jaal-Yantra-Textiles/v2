import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createPriceListsWorkflow } from "@medusajs/medusa/core-flows"

import { validatePriceListPrices, validatePriceListRules } from "../price-lists/helpers"
import { POST as createPriceList } from "../price-lists/route"
import { PartnerUpdatePriceListReq } from "../price-lists/validators"
import {
  assertStoreOwnsVariants,
  getPartnerStore,
  validatePartnerOwnsEntities,
  variantsOutsideStore,
} from "../helpers"

jest.mock("../helpers", () => ({
  ...jest.requireActual("../helpers"),
  validatePartnerOwnsEntities: jest.fn(),
  getPartnerStore: jest.fn(),
}))

jest.mock("@medusajs/medusa/core-flows", () => ({
  createPriceListsWorkflow: jest.fn(),
  deletePriceListsWorkflow: jest.fn(),
}))

/**
 * Partner scoping for price lists (#1405).
 *
 * A price list carries money, and `rules.customer_group_id` is the field that
 * decides WHOSE money. Owning the list says nothing about owning the group it
 * is scoped to — the same "validate both ends" rule that #1404 established for
 * customer groups, applied to the surface that actually prices a cart.
 */

const mocked = validatePartnerOwnsEntities as jest.MockedFunction<
  typeof validatePartnerOwnsEntities
>

const auth = { actor_id: "partner_mine" }
const container = {} as any

beforeEach(() => {
  mocked.mockReset()
  mocked.mockResolvedValue({ partner: {}, store: {} } as any)
})

describe("validatePriceListRules", () => {
  it("asserts ownership of every customer group named in the rules", async () => {
    await validatePriceListRules(
      auth,
      { customer_group_id: ["cg_mine", "cg_also_mine"] },
      container
    )

    expect(mocked).toHaveBeenCalledWith(
      auth,
      "customer_groups",
      ["cg_mine", "cg_also_mine"],
      container
    )
  })

  it("propagates the NOT_FOUND when a group belongs to another partner", async () => {
    mocked.mockRejectedValue(new Error("customer groups not found: cg_theirs"))

    await expect(
      validatePriceListRules(auth, { customer_group_id: ["cg_theirs"] }, container)
    ).rejects.toThrow("cg_theirs")
  })

  it("checks EVERY id, not just the first — a valid id must not smuggle in a foreign one", async () => {
    await validatePriceListRules(
      auth,
      { customer_group_id: ["cg_mine", "cg_theirs"] },
      container
    )

    expect(mocked.mock.calls[0][2]).toEqual(["cg_mine", "cg_theirs"])
  })

  it("skips the check when no customer group rule is present", async () => {
    // region_id and currency_code are platform-wide by design — there is no
    // partner dimension to assert, and calling the guard would 404 nothing.
    await validatePriceListRules(auth, { region_id: ["reg_1"] }, container)

    expect(mocked).not.toHaveBeenCalled()
  })

  it("skips the check for an absent, null or empty rule set", async () => {
    await validatePriceListRules(auth, undefined, container)
    await validatePriceListRules(auth, null, container)
    await validatePriceListRules(auth, { customer_group_id: [] }, container)

    expect(mocked).not.toHaveBeenCalled()
  })
})

/**
 * The other id a price list names: the variant on each price row. A fake
 * catalogue stands in for the database — two variants in the partner's own
 * store, one in somebody else's.
 */
const VARIANTS = [
  { id: "variant_mine_1", product_id: "prod_mine" },
  { id: "variant_mine_2", product_id: "prod_mine" },
  { id: "variant_theirs", product_id: "prod_theirs" },
]
const CHANNEL_PRODUCTS = [
  { product_id: "prod_mine", sales_channel_id: "sc_mine" },
  { product_id: "prod_theirs", sales_channel_id: "sc_theirs" },
]
const asList = (v: unknown) => (Array.isArray(v) ? v : [v])

const catalogue = () => {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "product_variant") {
      return { data: VARIANTS.filter((v) => asList(filters.id).includes(v.id)) }
    }
    if (entity === "product_sales_channel") {
      return {
        data: CHANNEL_PRODUCTS.filter(
          (r) =>
            asList(filters.product_id).includes(r.product_id) &&
            asList(filters.sales_channel_id).includes(r.sales_channel_id)
        ),
      }
    }
    throw new Error(`unexpected entity ${entity}`)
  })
  const link = { create: jest.fn() }
  const scope = {
    resolve: (key: string) => (key === ContainerRegistrationKeys.LINK ? link : { graph }),
  } as any
  return { graph, link, scope }
}

const myStore = { id: "store_mine", default_sales_channel_id: "sc_mine" }

describe("variantsOutsideStore", () => {
  it("names the variants whose product is not in the store, and the ones that do not exist", () => {
    expect(
      variantsOutsideStore(
        ["variant_mine_1", "variant_theirs", "variant_ghost"],
        VARIANTS,
        ["prod_mine"]
      )
    ).toEqual(["variant_theirs", "variant_ghost"])
  })

  it("is empty when every variant is the store's", () => {
    expect(variantsOutsideStore(["variant_mine_1", "variant_mine_2"], VARIANTS, ["prod_mine"])).toEqual([])
  })
})

describe("assertStoreOwnsVariants", () => {
  it("passes the store's own variants in two lookups, however many ids", async () => {
    const { graph, scope } = catalogue()

    await expect(
      assertStoreOwnsVariants(myStore, ["variant_mine_1", "variant_mine_2", "variant_mine_1"], scope)
    ).resolves.toBeUndefined()
    expect(graph).toHaveBeenCalledTimes(2)
  })

  it("refuses a variant from another store, even next to a valid one", async () => {
    const { scope } = catalogue()

    await expect(
      assertStoreOwnsVariants(myStore, ["variant_mine_1", "variant_theirs"], scope)
    ).rejects.toMatchObject({ type: "not_found", message: "Variant not found: variant_theirs" })
  })

  it("gives the same answer for a variant that does not exist", async () => {
    const { scope } = catalogue()

    await expect(assertStoreOwnsVariants(myStore, ["variant_ghost"], scope)).rejects.toMatchObject({
      type: "not_found",
      message: "Variant not found: variant_ghost",
    })
  })

  it("refuses everything for a store with no sales channel", async () => {
    const { graph, scope } = catalogue()

    await expect(
      assertStoreOwnsVariants({ default_sales_channel_id: null }, ["variant_mine_1"], scope)
    ).rejects.toMatchObject({ type: "not_found" })
    expect(graph).not.toHaveBeenCalled()
  })

  it("does nothing when no variant is named", async () => {
    const { graph, scope } = catalogue()

    await assertStoreOwnsVariants(myStore, [], scope)
    expect(graph).not.toHaveBeenCalled()
  })
})

describe("validatePriceListPrices", () => {
  it("checks the variant on EVERY price row", async () => {
    const { scope } = catalogue()

    await expect(
      validatePriceListPrices(
        myStore,
        [{ variant_id: "variant_mine_1" }, { variant_id: "variant_mine_2" }, { variant_id: "variant_theirs" }],
        scope
      )
    ).rejects.toMatchObject({ type: "not_found" })
  })

  it("skips a list with no prices", async () => {
    const { graph, scope } = catalogue()

    await validatePriceListPrices(myStore, undefined, scope)
    await validatePriceListPrices(myStore, [], scope)
    expect(graph).not.toHaveBeenCalled()
  })
})

describe("POST /partners/price-lists", () => {
  const run = jest.fn()
  const mockedStore = getPartnerStore as jest.MockedFunction<typeof getPartnerStore>
  const mockedCreate = createPriceListsWorkflow as unknown as jest.Mock

  const request = (scope: any, prices: any[]) =>
    ({
      auth_context: auth,
      scope,
      validatedBody: { title: "Wholesale", description: "Wholesale prices", prices },
    }) as any
  const response = () => {
    const res: any = { status: jest.fn(() => res), json: jest.fn() }
    return res
  }

  beforeEach(() => {
    run.mockReset()
    run.mockResolvedValue({ result: [{ id: "plist_1" }] })
    mockedCreate.mockReset()
    mockedCreate.mockReturnValue({ run })
    mockedStore.mockReset()
    mockedStore.mockResolvedValue({ partner: { id: "partner_mine" }, store: myStore } as any)
  })

  it("writes nothing when a price row names a variant outside the partner's store", async () => {
    const { link, scope } = catalogue()

    await expect(
      createPriceList(
        request(scope, [
          { variant_id: "variant_mine_1", currency_code: "inr", amount: 100 },
          { variant_id: "variant_theirs", currency_code: "inr", amount: 1 },
        ]),
        response()
      )
    ).rejects.toMatchObject({ type: "not_found" })

    expect(run).not.toHaveBeenCalled()
    expect(link.create).not.toHaveBeenCalled()
  })

  it("creates and links a list that names only the partner's own variants", async () => {
    const { link, scope } = catalogue()
    const res = response()

    await createPriceList(
      request(scope, [{ variant_id: "variant_mine_1", currency_code: "inr", amount: 100 }]),
      res
    )

    expect(run).toHaveBeenCalledTimes(1)
    expect(link.create).toHaveBeenCalledTimes(1)
    expect(res.status).toHaveBeenCalledWith(201)
  })
})

describe("PartnerUpdatePriceListReq", () => {
  it("does not let prices through on an update", () => {
    const parsed = PartnerUpdatePriceListReq.parse({
      title: "Renamed",
      prices: [{ variant_id: "variant_theirs", currency_code: "inr", amount: 1 }],
    })

    expect(parsed).toEqual({ title: "Renamed" })
  })
})
