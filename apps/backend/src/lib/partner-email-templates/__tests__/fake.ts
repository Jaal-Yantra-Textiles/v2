import { Modules, ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { EMAIL_TEMPLATES_MODULE } from "../../../modules/email_templates"
import EmailTemplatesService from "../../../modules/email_templates/service"

/**
 * An in-memory email_templates service. `getTemplateByKey` is the REAL method
 * (called on this fake), so the partner_id scoping it applies is the code
 * under test, not a copy.
 */
export function fakeTemplates(seed: any[] = []) {
  let n = 0
  const rows: any[] = seed.map((r) => ({
    id: `et_${++n}`,
    locale: "en",
    is_active: true,
    partner_id: null,
    metadata: null,
    from: "orders@jyt.test",
    deleted_at: null,
    updated_at: new Date(),
    ...r,
  }))
  const match = (r: any, filters: any, withDeleted = false) => {
    if (!withDeleted && r.deleted_at) return false
    for (const [k, v] of Object.entries(filters ?? {})) {
      if (Array.isArray(v)) {
        if (!v.includes(r[k])) return false
      } else if (v === null) {
        if (r[k] !== null && r[k] !== undefined) return false
      } else if (r[k] !== v) return false
    }
    return true
  }
  const svc: any = {
    rows,
    async listEmailTemplates(filters: any, config: any = {}) {
      return rows.filter((r) => match(r, filters, !!config?.withDeleted)).map((r) => ({ ...r }))
    },
    async listAndCountEmailTemplates(filters: any, config: any = {}) {
      const out = await svc.listEmailTemplates(filters, config)
      return [out, out.length]
    },
    async createEmailTemplates(data: any) {
      const row = { id: `et_${++n}`, locale: "en", is_active: true, partner_id: null, metadata: null, deleted_at: null, updated_at: new Date(), ...data }
      rows.push(row)
      return { ...row }
    },
    async updateEmailTemplates(data: any) {
      const row = rows.find((r) => r.id === data.id)
      Object.assign(row, data, { updated_at: new Date() })
      return { ...row }
    },
    async softDeleteEmailTemplates(ids: string[]) {
      for (const r of rows) if (ids.includes(r.id)) r.deleted_at = new Date()
    },
  }
  svc.getTemplateByKey = EmailTemplatesService.prototype.getTemplateByKey.bind(svc)
  svc.getPartnerTemplate = (EmailTemplatesService.prototype as any).getPartnerTemplate.bind(svc)
  return svc
}

export function fakeContainer(opts: {
  templates: any
  orders?: Record<string, { sales_channel_id: string | null }>
  identities?: Record<string, string>
}) {
  const sent: any[] = []
  const notifications = {
    sent,
    async createNotifications(n: any) {
      sent.push(n)
      return { id: `noti_${sent.length}` }
    },
  }
  const query = {
    async graph({ entity, filters }: any) {
      if (entity === "order") {
        const o = opts.orders?.[filters.id]
        return { data: o ? [{ id: filters.id, ...o }] : [] }
      }
      return { data: [] }
    },
  }
  const auth = {
    async listProviderIdentities({ auth_identity_id }: any) {
      const email = opts.identities?.[auth_identity_id]
      return email ? [{ provider: "emailpass", entity_id: email }] : []
    },
  }
  const map: Record<string, any> = {
    [EMAIL_TEMPLATES_MODULE]: opts.templates,
    [Modules.NOTIFICATION]: notifications,
    [Modules.AUTH]: auth,
    [ContainerRegistrationKeys.QUERY]: query,
    [ContainerRegistrationKeys.LOGGER]: { warn() {}, info() {}, error() {} },
    [Modules.STORE]: { async listStores() { return [{ name: "Test store" }] } },
  }
  return {
    notifications,
    resolve(key: string) {
      if (!(key in map)) throw new Error(`not registered: ${key}`)
      return map[key]
    },
  }
}
