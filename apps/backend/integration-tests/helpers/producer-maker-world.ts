import type { AxiosInstance } from "axios"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"

/**
 * A producer who hires a maker, through the real routes: partners, warehouses,
 * a design, an accepted and paid estimate. Services are used only for what no
 * partner route can set (plan, warehouse links, PayU's own confirmation).
 */
export const producerMakerWorld = (api: AxiosInstance, getContainer: () => any) => {
  const login = async (name: string) => {
    const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const email = `portal-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name, handle: `portal-${unique}`, admin: { email, first_name: "Test", last_name: "Partner" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await getContainer().resolve(PARTNER_MODULE).updatePartners({ id, status: "active" })
    return { id, email, password, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }
  type Partner = Awaited<ReturnType<typeof login>>

  const warehouse = async (partnerId: string, name: string, city = "Jaipur") => {
    const loc = await getContainer().resolve(Modules.STOCK_LOCATION).createStockLocations({
      name,
      address: { address_1: "1 Sample Road", city, country_code: "in", postal_code: "302001", province: "Rajasthan", phone: "9999999999" },
    })
    await getContainer()
      .resolve(ContainerRegistrationKeys.LINK)
      .create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } }])
    return loc.id as string
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: "Producer",
      slug: `producer-${partnerId.toLowerCase()}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({
      partner_id: partnerId,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
  }

  const rate = (partnerId: string, technique: string) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low: 800,
        price_high: 1000,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  /** JYT's production steps, as on prod: same names, one done by JYT staff. */
  const seedSteps = async () => {
    const svc: any = getContainer().resolve(TASKS_MODULE)
    const [prod] = await svc.createTaskCategories([{ name: "Production" }])
    const ids: Record<string, string> = {}
    for (const name of ["Pattern Cutting", "Stitching", "Embroidery", "Finishing", "Quality Check", "JYT Quality Check"]) {
      const row = await svc.createTaskTemplates({
        name,
        description: name,
        category_id: prod.id,
        ...(name === "JYT Quality Check" ? { done_by: "jyt" } : {}),
      })
      ids[name] = row.id
    }
    return ids
  }

  /** The producer asks this maker, who answers firm. Not accepted yet. */
  const askEstimate = async (producer: Partner, maker: Partner, designName: string, quantity = 6) => {
    const designId = (
      await api.post(
        "/partners/designs",
        { name: designName, description: "Sample design", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string
    const request = (
      await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [maker.id], facets: { technique: "stitching", quantity } },
        producer.headers
      )
    ).data.estimate_request
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    return { designId, requestId: request.id as string, responseId: request.estimates[0].response_id as string }
  }

  const payBill = async (billId: string) => {
    const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const [pending] = await bills.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${pending.id}`, txnid: `T-${pending.id}` },
      {
        verifyTransaction: (async (_t: string, _m?: number, ref?: string) => ({
          paid: true,
          status: "success",
          amount: null,
          raw: { udf1: ref },
        })) as any,
      }
    )
  }

  /** Accepted and paid: the maker has the job. */
  const startJob = async (producer: Partner, maker: Partner, designName: string, body: Record<string, unknown> = {}) => {
    const asked = await askEstimate(producer, maker, designName)
    const took = await api.post(
      `/partners/designs/${asked.designId}/estimate-requests/${asked.requestId}/accept`,
      { response_id: asked.responseId, payment_mode: "deposit", ...body },
      producer.headers
    )
    await payBill(took.data.bill.id)
    const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const [job] = await bills.listPurchaseBillJobs({ bill_id: took.data.bill.id })
    const runs: any = getContainer().resolve("production_runs")
    const makerRun = await runs.retrieveProductionRun(job.production_run_id)
    return {
      ...asked,
      billId: took.data.bill.id as string,
      jobId: job.id as string,
      makerRunId: makerRun.id as string,
      producerRunId: makerRun.parent_run_id as string,
    }
  }

  const finishJob = async (maker: Partner, makerRunId: string, made = 6) => {
    for (const step of ["accept", "start", "finish"]) {
      await api.post(`/partners/production-runs/${makerRunId}/${step}`, {}, maker.headers)
    }
    await api.post(`/partners/production-runs/${makerRunId}/complete`, { produced_quantity: made }, maker.headers)
  }

  return { login, warehouse, makeProducer, rate, seedSteps, askEstimate, payBill, startJob, finishJob }
}
