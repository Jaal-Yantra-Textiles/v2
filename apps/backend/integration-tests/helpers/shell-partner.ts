/**
 * A partner with a storefront website, for the store shell specs (#3033).
 * The partner logs in by email; the website is created directly and linked.
 */
const PASSWORD = "supersecret"
let seq = 0

export async function makeShellPartner(api: any, container: any, theme?: Record<string, unknown>) {
  const unique = `${Date.now()}-${++seq}`
  const email = `admshell-${unique}@medusa-test.com`
  const domain = `admshell-${unique}.test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  const first = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const created = await api.post(
    "/partners",
    { name: `Admin Shell ${unique}`, handle: `admin-shell-${unique}`, admin: { email, first_name: "A", last_name: "S" } },
    { headers: { Authorization: `Bearer ${first.data.token}` } }
  )
  const partnerId = created.data.partner.id as string
  const login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const partnerHeaders = { Authorization: `Bearer ${login.data.token}` }
  const website = await (container.resolve("websites") as any).createWebsites({
    domain,
    name: `Admin Shell Site ${unique}`,
    ...(theme ? { theme } : {}),
  })
  await (container.resolve("partner") as any).updatePartners({
    selector: { id: partnerId },
    data: { storefront_domain: domain, website_id: website.id },
  })
  return { partnerId, partnerHeaders, websiteId: website.id as string, domain }
}

export const shellVersionRows = async (container: any, websiteId: string) =>
  (container.resolve("websites") as any).listWebsiteShellVersions({ website_id: websiteId }, { order: { version: "ASC" } })
