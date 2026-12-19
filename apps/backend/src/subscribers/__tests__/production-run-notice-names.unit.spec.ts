import finishedHandler from "../production-run-notifications"
import escalationHandler from "../production-run-escalation-notifier"

const createNotifications = jest.fn().mockResolvedValue([])
const logger = { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() }

const makeContainer = (opts: { lookupsFail?: boolean } = {}) => ({
  resolve: (key: string) => {
    if (key === "logger") return logger
    if (key === "notification") return { createNotifications }
    if (opts.lookupsFail) throw new Error(`no ${key}`)
    if (key === "production_runs")
      return {
        retrieveProductionRun: async (id: string) => ({
          id,
          design_id: "des_1",
          partner_id: "part_1",
          quantity: 1,
        }),
      }
    if (key === "design") return { retrieveDesign: async () => ({ id: "des_1", name: "Indigo Robe" }) }
    if (key === "partner") return { retrievePartner: async () => ({ id: "part_1", name: "Sharlho" }) }
    return undefined
  },
})

const lastData = () => createNotifications.mock.calls.at(-1)![0].data

describe("run feed notices name the design and partner, and link the run", () => {
  beforeEach(() => {
    createNotifications.mockClear()
    process.env.ADMIN_BASE_URL = "https://v3.jaalyantra.com"
  })

  it("finished: design, partner, quantity, note and the run link", async () => {
    await finishedHandler({
      event: {
        name: "production_run.finished",
        data: { id: "prod_run_A", action: "finished", notes: "finished " },
      },
      container: makeContainer(),
    } as any)
    const d = lastData()
    expect(d.title).toBe("Run finished, review it: Indigo Robe")
    expect(d.description).toContain("Sharlho marked Indigo Robe (1 pcs) as finished.")
    expect(d.description).toContain('Partner\'s note: "finished"')
    expect(d.description).toContain(
      "Open: https://v3.jaalyantra.com/app/production-runs/prod_run_A"
    )
    expect(d.metadata.href).toBe("/production-runs/prod_run_A")
  })

  it("stalled: names the partner to chase", async () => {
    await escalationHandler({
      event: { name: "production_run.reminder_escalated", data: { production_run_id: "prod_run_B" } },
      container: makeContainer(),
    } as any)
    const d = lastData()
    expect(d.title).toBe("Run stalled: Indigo Robe (Sharlho)")
    expect(d.description).toContain("Indigo Robe (1 pcs) was accepted by Sharlho")
    expect(d.description).toContain("Sharlho still holds the work")
    expect(d.url).toBe("https://v3.jaalyantra.com/app/production-runs/prod_run_B")
  })

  it("still posts, with the run id, when every lookup fails", async () => {
    await finishedHandler({
      event: { name: "production_run.finished", data: { id: "prod_run_C", action: "finished" } },
      container: makeContainer({ lookupsFail: true }),
    } as any)
    const d = lastData()
    expect(d.title).toBe("Run finished, review it: prod_run_C")
    expect(d.description).toContain("The partner marked run prod_run_C as finished.")
    expect(d.description).toContain("/app/production-runs/prod_run_C")
  })
})
