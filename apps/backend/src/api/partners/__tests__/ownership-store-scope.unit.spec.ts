/**
 * 2026-12-11 audit tail: on `/partners/stores/:id/...` the ownership guards
 * must check the store in the URL, not the partner's FIRST store.
 */
import { validatePartnerEntityOwnership, validatePartnerOwnsEntities } from "../helpers"

const stores: Record<string, any> = {
  store_a: { id: "store_a", product_collections: [{ id: "pcol_a" }] },
  store_b: { id: "store_b", product_collections: [{ id: "pcol_b" }] },
  store_other: { id: "store_other", product_collections: [{ id: "pcol_x" }] },
}

const container: any = {
  resolve: () => ({
    graph: jest.fn(async ({ entity, filters }: any) => {
      if (entity === "partners") {
        // partner_1 owns store_a (first) and store_b; never store_other.
        if (filters.id !== "partner_1") return { data: [] }
        return { data: [{ id: "partner_1", stores: [stores.store_a, stores.store_b], admins: [] }] }
      }
      if (entity === "stores") return { data: stores[filters.id] ? [stores[filters.id]] : [] }
      return { data: [] }
    }),
  }),
}
const auth = { actor_id: "partner_1" }

describe("ownership guards honour the store id", () => {
  it("without storeId keeps the legacy first-store behaviour", async () => {
    await expect(
      validatePartnerOwnsEntities(auth, "product_collections", ["pcol_a"], container)
    ).resolves.toMatchObject({ store: { id: "store_a" } })
    await expect(
      validatePartnerOwnsEntities(auth, "product_collections", ["pcol_b"], container)
    ).rejects.toThrow(/not found/)
  })

  it("with storeId checks THAT store", async () => {
    await expect(
      validatePartnerOwnsEntities(auth, "product_collections", ["pcol_b"], container, "store_b")
    ).resolves.toMatchObject({ store: { id: "store_b" } })
    await expect(
      validatePartnerOwnsEntities(auth, "product_collections", ["pcol_a"], container, "store_b")
    ).rejects.toThrow(/not found/)
    await expect(
      validatePartnerEntityOwnership(auth, "product_collections", "pcol_b", container, "store_b")
    ).resolves.toMatchObject({ store: { id: "store_b" } })
  })

  it("refuses a storeId the partner does not own", async () => {
    await expect(
      validatePartnerOwnsEntities(auth, "product_collections", ["pcol_x"], container, "store_other")
    ).rejects.toThrow(/not associated/)
    await expect(
      validatePartnerEntityOwnership(auth, "product_collections", "pcol_x", container, "store_other")
    ).rejects.toThrow(/not associated/)
  })
})
