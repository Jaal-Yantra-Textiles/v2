import { Modules } from "@medusajs/framework/utils"
import Scrypt from "scrypt-kdf"

import { PARTNER_PLAN_MODULE } from "../../apps/backend/src/modules/partner-plan"

const PASSWORD = "supersecret"

/** A partner with a login whose email is confirmed, so the portal lets them straight in. */
export async function createPartnerLogin(container: any, name: string, slug: string) {
  const partners: any = container.resolve("partner")
  const auth: any = container.resolve(Modules.AUTH)
  const handle = `${slug}-${Date.now()}`
  const email = `${handle}@jyt.test`
  const partner = [await partners.createPartners({ name, handle, status: "active", is_verified: true })].flat()[0]
  await partners.createPartnerAdmins({ email, first_name: "E2E", last_name: "Partner", role: "admin", partner_id: partner.id })
  const hash = await Scrypt.kdf(PASSWORD, { logN: 15, r: 8, p: 1 })
  const identity: any = [
    await auth.createAuthIdentities({
      provider_identities: [{ provider: "emailpass", entity_id: email, provider_metadata: { password: hash.toString("base64") } }],
      app_metadata: { partner_id: partner.id },
    }),
  ].flat()[0]
  const now = new Date()
  await auth.createAuthVerifications([
    { auth_identity_id: identity.id, entity_id: email, entity_type: "email", code_provider: "emailpass", requested_at: now, verified_at: now },
  ])
  return { id: partner.id as string, name, email, password: PASSWORD }
}

/** The plan that lets a partner ask makers for a price. */
export async function giveProducerPlan(container: any, partnerId: string) {
  const plans: any = container.resolve(PARTNER_PLAN_MODULE)
  const plan = await plans.createPartnerPlans({
    name: "Producer",
    slug: `producer-${partnerId.toLowerCase()}`,
    price: 2000,
    currency_code: "inr",
    features: { producer: true },
  })
  await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
}
