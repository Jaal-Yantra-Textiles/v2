import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { PARTNER_PAYMENT_CONFIG_MODULE } from "../../../../modules/partner-payment-config"
import {
  hasPlaintextSecret,
  sealStoredCredentials,
} from "../../../../modules/partner-payment-config/lib/credentials"
import type {
  MaintenanceChange,
  MaintenanceJob,
  MaintenanceJobResult,
} from "./registry"

/**
 * #2717 — seal partner payment secrets stored before sealing existed.
 *
 * partner_payment_config.credentials held a partner's PayU salt (and, from the
 * old Stripe option, a Stripe secret key) as PLAINTEXT JSON. New writes store
 * them sealed (lib/credentials.ts); this seals the rows already there.
 * Readers accept both shapes, so running it is safe at any time.
 *
 * Idempotent: a row with nothing in plaintext is skipped. The change list
 * names WHICH secret fields would be sealed — never their values.
 */

const paramsSchema = z.object({
  limit: z.number().int().positive().max(5000).optional().default(1000),
})

export const sealPartnerPaymentSecretsJob: MaintenanceJob = {
  id: "seal-partner-payment-secrets",
  label: "Seal partner payment secrets",
  description:
    "Encrypt partner payment secrets (PayU salt, old Stripe keys) that were stored as plaintext in partner_payment_config.credentials before #2717. Dry-run lists the configs and which secret fields would be sealed (never the values); apply seals them with ENCRYPTION_KEY. Checkout reads both shapes, so this is safe to run any time. Idempotent.",
  params: [
    {
      name: "limit",
      type: "number",
      required: false,
      description: "Max configs to scan per call (default 1000)",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params ?? {})
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }

    const service: any = container.resolve(PARTNER_PAYMENT_CONFIG_MODULE)
    const configs: any[] = await service.listPartnerPaymentConfigs(
      {},
      { take: parsed.data.limit }
    )

    const changes: MaintenanceChange[] = []
    const errors: Array<{ id: string; message: string }> = []
    let sealed = 0

    for (const c of configs) {
      if (!hasPlaintextSecret(c.credentials)) continue
      const fields = ["merchant_salt", "api_key"].filter(
        (f) => typeof c.credentials?.[f] === "string"
      )
      changes.push({
        entity: "partner_payment_config",
        id: c.id,
        field: "credentials",
        before: `plaintext: ${fields.join(", ")}`,
        after: `sealed: ${fields.join(", ")}`,
        note: `partner ${c.partner_id}, provider ${c.provider_id}`,
      })

      if (dry_run) {
        sealed++
        continue
      }
      try {
        await service.updatePartnerPaymentConfigs({
          id: c.id,
          credentials: sealStoredCredentials(c.credentials),
        })
        sealed++
      } catch (e: any) {
        errors.push({ id: c.id, message: e?.message ?? String(e) })
      }
    }

    return {
      job_id: sealPartnerPaymentSecretsJob.id,
      dry_run,
      applied: !dry_run && sealed > 0,
      summary: `${dry_run ? "Would seal" : "Sealed"} ${sealed} of ${configs.length} partner payment config(s)${
        errors.length ? `, ${errors.length} error(s)` : ""
      }.`,
      changes,
      errors,
    }
  },
}

export default sealPartnerPaymentSecretsJob
