import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import Scrypt from "scrypt-kdf"
import * as fs from "fs"
import * as path from "path"
import {
  SELLER_TERMS_VERSION,
  SUPPLY_TERMS_VERSION,
  termsAcceptance,
  withTermsAccepted,
  withTermsAcceptedFor,
} from "../../apps/backend/src/lib/seller-terms"

/**
 * Fixture for `partner-shared-folder-guide.spec.ts`, which writes the
 * screenshots for the web-jyt guide "Upload to a shared folder".
 *
 * Seeds: a partner that can log in, two people linked to it, a folder assigned
 * to one of them holding three photos (public URLs, so nothing is uploaded
 * to S3), and an admin login for the admin-side screenshots.
 *
 * Run: pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-shared-folder.ts
 * Writes apps/backend/.e2e-shared-folder-seed.json for the spec.
 */
const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-shared-folder-seed.json")
const PASSWORD = "supersecret"
const ADMIN_PASSWORD = "e2etest123!"

const PHOTOS = [
  {
    name: "kantha-stitch-detail.jpg",
    url: "https://automatic.jaalyantra.com/automatica/kantha-quilt-white-stitch-detail-01M8XKCZTW43E1HQR0FBWWHZ6C.jpg",
  },
  {
    name: "kantha-quilt-rolled.jpg",
    url: "https://automatic.jaalyantra.com/automatica/kantha-quilt-white-rolled-01M8XKCZTMNQAF45AG5XBV530Z.jpg",
  },
  { name: "tea-towel-sage.jpeg", url: "https://automatic.jaalyantra.com/automatica/IMG_0460.jpeg" },
]

export default async function seedSharedFolder({ container }: ExecArgs) {
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const partnerModule: any = container.resolve("partner")
  const personModule: any = container.resolve("person")
  const mediaModule: any = container.resolve("media")
  const authModule: any = container.resolve(Modules.AUTH)
  const userModule: any = container.resolve(Modules.USER)
  const stamp = Date.now()

  // ── Partner who can log in (active, verified, email verified, terms done) ──
  const email = `e2e-folder-${stamp}@jyt.test`
  const partner = await partnerModule.createPartners({
    name: "Murshidabad Kantha Collective",
    handle: `e2e-folder-${stamp}`,
    status: "active",
    is_verified: true,
  })
  await partnerModule.updatePartners({
    id: partner.id,
    metadata: withTermsAcceptedFor(
      "supply",
      withTermsAccepted(partner.metadata, termsAcceptance(SELLER_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)),
      termsAcceptance(SUPPLY_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)
    ),
  })
  await partnerModule.createPartnerAdmins({ email, first_name: "Rehana", last_name: "Begum", role: "admin", partner_id: partner.id })
  const reg: any = await authModule.register("emailpass", { body: { email, password: PASSWORD } } as any)
  if (!reg?.success) throw new Error(`shared-folder seed: register failed: ${reg?.error}`)
  const identity: any = await authModule.updateAuthIdentities({ id: reg.authIdentity.id, app_metadata: { partner_id: partner.id } })
  const now = new Date()
  await authModule.createAuthVerifications([
    { auth_identity_id: identity.id, entity_id: email, entity_type: "email", code_provider: "emailpass", requested_at: now, verified_at: now },
  ])

  // ── Two people, linked to the partner ──
  const people = await personModule.createPeople([
    { first_name: "Rehana", last_name: "Begum", email: `rehana-${stamp}@jyt.test` },
    { first_name: "Salma", last_name: "Khatun", email: `salma-${stamp}@jyt.test` },
  ])
  for (const p of people) {
    await link.create({ partner: { partner_id: partner.id }, person: { person_id: p.id } })
  }

  // ── The folder, assigned to both people, with photos already in it ──
  const folder = await mediaModule.createFolders({
    name: "Kantha quilt samples",
    slug: `kantha-quilt-samples-${stamp}`,
    description: "Progress photos of the white kantha quilts for Silau",
    path: `/kantha-quilt-samples-${stamp}`,
  })
  // ONE person only: links/person-folder.ts makes a folder belong to a single
  // person (Medusa refuses a second person for the same folder).
  await link.create({ person: { person_id: people[0].id }, media: { folder_id: folder.id } })
  for (const photo of PHOTOS) {
    await mediaModule.createMediaFiles({
      file_name: photo.name,
      original_name: photo.name,
      file_path: photo.url,
      file_size: 850_000,
      file_type: "image",
      mime_type: "image/jpeg",
      extension: photo.name.split(".").pop(),
      folder_id: folder.id,
      metadata: { uploaded_by_partner_id: partner.id, uploaded_by_partner_name: partner.name },
    })
  }

  // ── Admin login, for the admin-side screenshots ──
  const adminEmail = `e2e-folder-admin-${stamp}@jyt.test`
  const user = await userModule.createUsers({ first_name: "E2E", last_name: "Admin", email: adminEmail })
  const hash = await Scrypt.kdf(ADMIN_PASSWORD, { logN: 15, r: 8, p: 1 })
  await authModule.createAuthIdentities({
    provider_identities: [{ provider: "emailpass", entity_id: adminEmail, provider_metadata: { password: hash.toString("base64") } }],
    app_metadata: { user_id: user.id },
  })

  fs.writeFileSync(
    SEED_FILE,
    JSON.stringify(
      {
        partnerId: partner.id,
        partnerEmail: email,
        partnerPassword: PASSWORD,
        personIds: people.map((p: any) => p.id),
        folderId: folder.id,
        folderName: folder.name,
        adminEmail,
        adminPassword: ADMIN_PASSWORD,
      },
      null,
      2
    )
  )
  logger.info(`shared-folder seed written to ${SEED_FILE}`)
}
