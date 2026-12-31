import ProductionPolicyService from "../service"

/**
 * The default policy row is created by whoever asks first. When two calls ask
 * together on an empty database, the one whose insert is refused must use the
 * other's row: refusing it left a run nobody could complete at that moment.
 */
const serviceWith = (over: { list: jest.Mock; create: jest.Mock }) => {
  const service: any = Object.create(ProductionPolicyService.prototype)
  service.listProductionRunPolicies = over.list
  service.createProductionRunPolicies = over.create
  return service as ProductionPolicyService
}

const duplicate = new Error("Production run policies with key: default, already exists.")

describe("the first production policy", () => {
  it("uses the row another call created in between", async () => {
    const row = { id: "prod_pol_other", key: "default", config: { transitions: { complete_work_from: ["finished"] } } }
    const list = jest.fn().mockResolvedValueOnce([]).mockResolvedValue([row])
    const create = jest.fn().mockRejectedValue(duplicate)
    const service = serviceWith({ list, create })

    expect(await service.getOrCreatePolicy()).toBe(row)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it("lets two calls at the same moment both read one policy", async () => {
    const rows: any[] = []
    const list = jest.fn(async () => {
      const seen = [...rows]
      await new Promise((r) => setTimeout(r, 5))
      return seen
    })
    const create = jest.fn(async (row: any) => {
      if (rows.length) throw duplicate
      rows.push({ id: "prod_pol_1", ...row })
      return rows[0]
    })
    const service = serviceWith({ list, create } as any)

    const [a, b] = await Promise.all([service.getPolicyConfig(), service.getPolicyConfig()])
    expect(create).toHaveBeenCalledTimes(2)
    expect(rows).toHaveLength(1)
    expect(a).toEqual(b)
  })

  it("still fails when the row could not be created at all", async () => {
    const list = jest.fn().mockResolvedValue([])
    const create = jest.fn().mockRejectedValue(new Error("database is down"))
    await expect(serviceWith({ list, create }).getOrCreatePolicy()).rejects.toThrow("database is down")
  })
})
