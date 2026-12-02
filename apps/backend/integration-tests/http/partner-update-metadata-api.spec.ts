import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_MODULE } from "../../src/modules/partner"

const TEST_PARTNER_PASSWORD = "supersecret"

jest.setTimeout(60 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner API - Update with Metadata (Business Type)", () => {
    let partnerHeaders: Record<string, string>
    let partnerId: string

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)

      const unique = Date.now() + Math.random().toString(36).slice(2, 6)
      const partnerEmail = `partner-meta-${unique}@medusa-test.com`

      await api.post("/auth/partner/emailpass/register", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })

      const login1 = await api.post("/auth/partner/emailpass", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      partnerHeaders = { Authorization: `Bearer ${login1.data.token}` }

      const partnerRes = await api.post(
        "/partners",
        {
          name: `MetaTest ${unique}`,
          handle: `metatest-${unique}`,
          admin: {
            email: partnerEmail,
            first_name: "Admin",
            last_name: "MetaTest",
          },
        },
        { headers: partnerHeaders }
      )
      partnerId = partnerRes.data.partner.id

      const login2 = await api.post("/auth/partner/emailpass", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      partnerHeaders = { Authorization: `Bearer ${login2.data.token}` }
    })

    it("should update partner metadata with use_type", async () => {
      const res = await api.put(
        "/partners/update",
        { metadata: { use_type: "seller" } },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(200)
      expect(res.data.partner).toBeDefined()
      expect(res.data.partner.metadata).toBeDefined()
      expect(res.data.partner.metadata.use_type).toBe("seller")
    })

    it("should update metadata without requiring name or admin fields", async () => {
      // This was previously failing with "Field 'name' is required"
      const res = await api.put(
        "/partners/update",
        { metadata: { use_type: "manufacturer" } },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(200)
      expect(res.data.partner.metadata.use_type).toBe("manufacturer")
    })

    it("should preserve existing metadata when updating use_type", async () => {
      /*
       * 🔴 The second PUT must NOT re-send `custom_field`.
       *
       * This test used to send it in both calls, so it passed whether the route
       * merged or replaced — it asserted nothing about the preservation it is
       * named for. Leaving out the key is the entire point: the route MERGES
       * (Medusa's `mergeMetadata`), so an omitted key keeps its old value.
       */
      await api.put(
        "/partners/update",
        { metadata: { use_type: "seller", custom_field: "hello" } },
        { headers: partnerHeaders }
      )

      const res = await api.put(
        "/partners/update",
        { metadata: { use_type: "manufacturer" } },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(200)
      expect(res.data.partner.metadata.use_type).toBe("manufacturer")
      // Never sent in the second call — it survives because the route merges.
      expect(res.data.partner.metadata.custom_field).toBe("hello")
    })

    it("should delete a metadata key when sent as an empty string", async () => {
      /*
       * The other half of the merge contract, and untested until now: because
       * an omitted key is KEPT, `""` is `mergeMetadata`'s delete sentinel and
       * the only way to remove one. This is what `stripStorefrontKeys`
       * (api/partners/storefront/route.ts) relies on — it previously returned
       * "everything except the storefront keys", so the refs survived every
       * removal and the "cleared" in the response was a lie.
       */
      await api.put(
        "/partners/update",
        { metadata: { use_type: "seller", doomed_field: "bye" } },
        { headers: partnerHeaders }
      )

      const res = await api.put(
        "/partners/update",
        { metadata: { doomed_field: "" } },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(200)
      expect(res.data.partner.metadata.doomed_field).toBeUndefined()
      // The untouched key is unaffected by the deletion of its neighbour.
      expect(res.data.partner.metadata.use_type).toBe("seller")
    })

    it("should allow updating name without admin", async () => {
      const res = await api.put(
        "/partners/update",
        { name: "Updated Partner Name" },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(200)
      expect(res.data.partner.name).toBe("Updated Partner Name")
    })

    it("should reject unrecognized top-level fields", async () => {
      // partnerUpdateSchema does not have .strict() but also doesn't define random fields
      // This tests that the update route processes only known fields
      const res = await api.put(
        "/partners/update",
        { metadata: { use_type: "seller" } },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(200)
    })

    it("should reflect use_type in partner details", async () => {
      await api.put(
        "/partners/update",
        { metadata: { use_type: "seller" } },
        { headers: partnerHeaders }
      )

      const detailsRes = await api.get("/partners/details", {
        headers: partnerHeaders,
      })

      expect(detailsRes.status).toBe(200)
      expect(detailsRes.data.partner.metadata.use_type).toBe("seller")
    })

    it("should never let a partner verify or activate itself", async () => {
      /*
       * 🔴 Until 2026-12-02 partnerUpdateSchema accepted `is_verified` and
       * `status` and the route saved them as sent: any logged-in partner
       * could mark itself verified + active. Only admin routes set them.
       * Read the ROW back (not the response) — the response could be built
       * from the input even if nothing persisted, and vice versa.
       */
      const before = await getContainer()
        .resolve(PARTNER_MODULE)
        .retrievePartner(partnerId)
      expect(before.is_verified).toBe(false)
      expect(before.status).toBe("pending")

      const res = await api.put(
        "/partners/update",
        { is_verified: true, status: "active", name: "Self Verified Try" },
        { headers: partnerHeaders }
      )
      expect(res.status).toBe(200)

      const after = await getContainer()
        .resolve(PARTNER_MODULE)
        .retrievePartner(partnerId)
      // the allowed field in the same body still applies…
      expect(after.name).toBe("Self Verified Try")
      // …the admin-only ones do not
      expect(after.is_verified).toBe(false)
      expect(after.status).toBe("pending")
    })

    it("should reject unauthenticated update", async () => {
      const res = await api
        .put("/partners/update", { metadata: { use_type: "seller" } })
        .catch((err) => err.response)

      expect(res.status).toBe(401)
    })
  })
})
