import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_PAYMENT_CONFIG_MODULE } from "../../src/modules/partner-payment-config"
import { readPayuSalt } from "../../src/modules/partner-payment-config/lib/credentials"

const TEST_PARTNER_PASSWORD = "supersecret"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner Payment Config API", () => {
    let partnerHeaders: Record<string, string>
    let partnerId: string

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)

      const unique = Date.now()
      const partnerEmail = `partner-pay-${unique}@medusa-test.com`

      // Register + login
      await api.post("/auth/partner/emailpass/register", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })

      const login1 = await api.post("/auth/partner/emailpass", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      partnerHeaders = { Authorization: `Bearer ${login1.data.token}` }

      // Create partner
      const createRes = await api.post(
        "/partners",
        {
          name: `Pay Test ${unique}`,
          handle: `pay-test-${unique}`,
          admin: {
            email: partnerEmail,
            first_name: "Pay",
            last_name: "Tester",
          },
        },
        { headers: partnerHeaders }
      )
      partnerId = createRes.data.partner.id

      // Fresh token
      const login2 = await api.post("/auth/partner/emailpass", {
        email: partnerEmail,
        password: TEST_PARTNER_PASSWORD,
      })
      partnerHeaders = { Authorization: `Bearer ${login2.data.token}` }
    })

    it("should list empty payment configs initially", async () => {
      const res = await api.get("/partners/payment-config", {
        headers: partnerHeaders,
      })

      expect(res.status).toBe(200)
      expect(res.data.payment_configs).toEqual([])
    })

    it("should create a PayU payment config", async () => {
      const res = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "test_merchant_key_123",
            merchant_salt: "test_merchant_salt_456",
            mode: "test",
          },
        },
        { headers: partnerHeaders }
      )

      expect(res.status).toBe(201)
      expect(res.data.payment_config).toBeDefined()
      expect(res.data.payment_config.provider_id).toBe("pp_payu_payu")
      expect(res.data.payment_config.is_active).toBe(true)

      // Credentials should be masked in response; the salt is never shown
      expect(res.data.payment_config.credentials.merchant_key).toContain("****")
      expect(res.data.payment_config.credentials.merchant_salt).toBe("••••••")
      expect(JSON.stringify(res.data)).not.toContain("test_merchant_salt_456")
    })

    it("stores the salt SEALED, never as plaintext (#2717)", async () => {
      const created = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "sealed_key_1",
            merchant_salt: "sealed_salt_secret_1",
            mode: "live",
          },
        },
        { headers: partnerHeaders }
      )

      // Read the ROW, not the response.
      const row = await getContainer()
        .resolve(PARTNER_PAYMENT_CONFIG_MODULE)
        .retrievePartnerPaymentConfig(created.data.payment_config.id)
      expect(row.credentials.merchant_salt).toBeUndefined()
      expect(row.credentials.merchant_salt_sealed?.encrypted).toBeTruthy()
      expect(JSON.stringify(row.credentials)).not.toContain("sealed_salt_secret_1")
      // …and the server can still open it for checkout
      expect(readPayuSalt(row.credentials)).toBe("sealed_salt_secret_1")
      expect(row.credentials.merchant_key).toBe("sealed_key_1")
      expect(row.credentials.mode).toBe("live")
    })

    it("GET by id masks the credentials too (#2717)", async () => {
      const created = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: { merchant_key: "byid_key_123", merchant_salt: "byid_salt_secret" },
        },
        { headers: partnerHeaders }
      )
      const res = await api.get(
        `/partners/payment-config/${created.data.payment_config.id}`,
        { headers: partnerHeaders }
      )
      expect(res.status).toBe(200)
      expect(JSON.stringify(res.data)).not.toContain("byid_salt_secret")
      expect(JSON.stringify(res.data)).not.toContain("encrypted")
      expect(res.data.payment_config.credentials.merchant_salt).toBe("••••••")
    })

    it("an update that only changes mode keeps the salt (#2717)", async () => {
      const created = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: { merchant_key: "mode_key", merchant_salt: "mode_salt_keep", mode: "test" },
        },
        { headers: partnerHeaders }
      )
      const id = created.data.payment_config.id

      const res = await api.post(
        `/partners/payment-config/${id}`,
        { credentials: { mode: "live" } },
        { headers: partnerHeaders }
      )
      expect(res.status).toBe(200)

      const row = await getContainer()
        .resolve(PARTNER_PAYMENT_CONFIG_MODULE)
        .retrievePartnerPaymentConfig(id)
      expect(row.credentials.mode).toBe("live")
      expect(row.credentials.merchant_key).toBe("mode_key")
      expect(readPayuSalt(row.credentials)).toBe("mode_salt_keep")
    })

    it("should list payment configs after creation", async () => {
      // Create config
      await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "my_key_abc",
            merchant_salt: "my_salt_xyz",
            mode: "test",
          },
        },
        { headers: partnerHeaders }
      )

      // List
      const res = await api.get("/partners/payment-config", {
        headers: partnerHeaders,
      })

      expect(res.status).toBe(200)
      expect(res.data.payment_configs.length).toBe(1)
      expect(res.data.payment_configs[0].provider_id).toBe("pp_payu_payu")
    })

    it("should upsert: creating same provider updates existing config", async () => {
      // Create initial
      const first = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "old_key_111",
            merchant_salt: "old_salt_222",
            mode: "test",
          },
        },
        { headers: partnerHeaders }
      )

      // Create again with same provider — should update
      const second = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "new_key_333",
            merchant_salt: "new_salt_444",
            mode: "live",
          },
        },
        { headers: partnerHeaders }
      )

      expect(second.status).toBe(200) // 200 = updated, not 201

      // Should still have only one config
      const list = await api.get("/partners/payment-config", {
        headers: partnerHeaders,
      })
      expect(list.data.payment_configs.length).toBe(1)
    })

    it("should update a config by ID", async () => {
      // Create
      const created = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "key_to_update",
            merchant_salt: "salt_to_update",
            mode: "test",
          },
        },
        { headers: partnerHeaders }
      )

      const configId = created.data.payment_config.id

      // Update
      const updated = await api.post(
        `/partners/payment-config/${configId}`,
        {
          is_active: false,
        },
        { headers: partnerHeaders }
      )

      expect(updated.status).toBe(200)
      expect(updated.data.payment_config.is_active).toBe(false)
    })

    it("should delete a config by ID", async () => {
      // Create
      const created = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "key_to_delete",
            merchant_salt: "salt_to_delete",
          },
        },
        { headers: partnerHeaders }
      )

      const configId = created.data.payment_config.id

      // Delete
      const deleteRes = await api.delete(
        `/partners/payment-config/${configId}`,
        { headers: partnerHeaders }
      )

      expect(deleteRes.status).toBe(200)
      expect(deleteRes.data.deleted).toBe(true)

      // Should be gone
      const list = await api.get("/partners/payment-config", {
        headers: partnerHeaders,
      })
      expect(list.data.payment_configs.length).toBe(0)
    })

    it("rejects a pasted Stripe key — Stripe goes through Connect (#2717)", async () => {
      // Checkout never used a pasted Stripe secret key; storing it was all risk.
      const res = await api
        .post(
          "/partners/payment-config",
          {
            provider_id: "pp_stripe_stripe",
            credentials: { api_key: "sk_test_abc123def456" },
          },
          { headers: partnerHeaders }
        )
        .catch((e) => e.response)

      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toContain("Stripe Connect")
      const list = await api.get("/partners/payment-config", { headers: partnerHeaders })
      expect(list.data.payment_configs.length).toBe(0)
    })

    it("should reject invalid provider_id", async () => {
      try {
        await api.post(
          "/partners/payment-config",
          {
            provider_id: "pp_invalid_provider",
            credentials: { key: "value" },
          },
          { headers: partnerHeaders }
        )
        fail("Should have thrown")
      } catch (e: any) {
        expect(e.response.status).toBe(400)
      }
    })

    it("should not allow access to another partner's config", async () => {
      // Create config as current partner
      const created = await api.post(
        "/partners/payment-config",
        {
          provider_id: "pp_payu_payu",
          credentials: {
            merchant_key: "partner1_key",
            merchant_salt: "partner1_salt",
          },
        },
        { headers: partnerHeaders }
      )

      const configId = created.data.payment_config.id

      // Create a second partner
      const unique2 = Date.now() + 1
      const email2 = `partner-pay2-${unique2}@medusa-test.com`

      await api.post("/auth/partner/emailpass/register", {
        email: email2,
        password: TEST_PARTNER_PASSWORD,
      })
      const login2 = await api.post("/auth/partner/emailpass", {
        email: email2,
        password: TEST_PARTNER_PASSWORD,
      })
      const headers2 = { Authorization: `Bearer ${login2.data.token}` }

      await api.post(
        "/partners",
        {
          name: `Partner 2 ${unique2}`,
          handle: `partner2-${unique2}`,
          admin: { email: email2, first_name: "P2", last_name: "Test" },
        },
        { headers: headers2 }
      )

      const login2b = await api.post("/auth/partner/emailpass", {
        email: email2,
        password: TEST_PARTNER_PASSWORD,
      })
      const headers2b = { Authorization: `Bearer ${login2b.data.token}` }

      // Partner 2 should not see partner 1's config
      try {
        await api.get(`/partners/payment-config/${configId}`, {
          headers: headers2b,
        })
        fail("Should have thrown")
      } catch (e: any) {
        expect(e.response.status).toBe(404)
      }
    })
  })
})
