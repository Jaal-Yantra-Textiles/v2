/**
 * #343 — a partner's store instance (JYT_INSTANCE_PROFILE=store) answers the
 * JYT network's routes with 404 "not part of this store", ahead of auth, and
 * leaves the shop's own routes alone. On JYT (no profile) nothing changes.
 */
import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { NOT_ON_THIS_STORE } from "../../src/lib/instance-profile"

jest.setTimeout(120 * 1000)

const ORIGINAL = process.env.JYT_INSTANCE_PROFILE
const status = async (p: Promise<any>) => {
  try {
    const r = await p
    return { status: r.status, data: r.data }
  } catch (e: any) {
    return { status: e.response?.status, data: e.response?.data }
  }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.JYT_INSTANCE_PROFILE
    else process.env.JYT_INSTANCE_PROFILE = ORIGINAL
  })

  describe("store instance profile", () => {
    it("blocks network routes before auth, only on a store instance", async () => {
      delete process.env.JYT_INSTANCE_PROFILE
      const onJyt = await status(api.get("/partners/designs"))
      expect(onJyt.status).toBe(401)

      process.env.JYT_INSTANCE_PROFILE = "store"
      for (const path of [
        "/partners/designs",
        "/partners/production-runs?limit=1",
        "/partners/inventory-orders",
        "/partners/billing",
      ]) {
        const r = await status(api.get(path))
        expect({ path, status: r.status, message: r.data?.message }).toEqual({
          path,
          status: 404,
          message: NOT_ON_THIS_STORE,
        })
      }
      // The shop's own partner routes still reach their own auth.
      expect((await status(api.get("/partners/orders"))).status).toBe(401)
      expect((await status(api.get("/partners/stores"))).status).toBe(401)
    })

    it("an admin keeps the shop's admin routes and loses the network's", async () => {
      await createAdminUser(getContainer())
      const headers = await getAuthHeaders(api)

      process.env.JYT_INSTANCE_PROFILE = "store"
      expect((await status(api.get("/admin/orders?limit=1", headers))).status).toBe(200)
      expect((await status(api.get("/admin/products?limit=1", headers))).status).toBe(200)
      const crm = await status(api.get("/admin/production-runs?limit=1", headers))
      expect(crm.status).toBe(404)
      expect(crm.data?.message).toBe(NOT_ON_THIS_STORE)

      delete process.env.JYT_INSTANCE_PROFILE
      expect((await status(api.get("/admin/production-runs?limit=1", headers))).status).toBe(200)
    })
  })
})
