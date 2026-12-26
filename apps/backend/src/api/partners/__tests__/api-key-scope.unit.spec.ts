import {
  deleteApiKeysWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  revokeApiKeysWorkflow,
  updateApiKeysWorkflow,
} from "@medusajs/medusa/core-flows"

import { DELETE as deleteKey, GET as getKey, POST as updateKey } from "../api-keys/[id]/route"
import { POST as revokeKey } from "../api-keys/[id]/revoke/route"
import { POST as changeChannels } from "../api-keys/[id]/sales-channels/route"
import { getPartnerFromAuthContext } from "../helpers"

jest.mock("../helpers", () => ({ getPartnerFromAuthContext: jest.fn() }))

jest.mock("@medusajs/medusa/core-flows", () => ({
  createApiKeysWorkflow: jest.fn(),
  deleteApiKeysWorkflow: jest.fn(),
  linkSalesChannelsToApiKeyWorkflow: jest.fn(),
  revokeApiKeysWorkflow: jest.fn(),
  updateApiKeysWorkflow: jest.fn(),
}))

/**
 * Every `/partners/api-keys/:id` route runs the shared rule in
 * `src/lib/partner-api-keys.ts` BEFORE it writes. Partner A owns `sc_a`; the
 * shared key also carries partner B's `sc_b`.
 */
const KEYS = [
  { id: "apk_a", type: "publishable", revoked_at: null, sales_channels: [{ id: "sc_a" }] },
  { id: "apk_b", type: "publishable", revoked_at: null, sales_channels: [{ id: "sc_b" }] },
  { id: "apk_shared", type: "publishable", revoked_at: null, sales_channels: [{ id: "sc_a" }, { id: "sc_b" }] },
]
const asList = (v: unknown) => (Array.isArray(v) ? v : [v])

const graph = jest.fn(async ({ entity, filters }: any) => {
  if (entity === "partners") {
    return { data: [{ id: "partner_a", stores: [{ id: "store_a", default_sales_channel_id: "sc_a" }] }] }
  }
  if (entity === "api_keys") {
    return { data: KEYS.filter((k) => asList(filters.id).includes(k.id)) }
  }
  throw new Error(`unexpected entity ${entity}`)
})
const scope = { resolve: () => ({ graph }) } as any

const run = jest.fn()
const workflows = [
  deleteApiKeysWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  revokeApiKeysWorkflow,
  updateApiKeysWorkflow,
] as unknown as jest.Mock[]

const request = (id: string, body: any = {}) =>
  ({ auth_context: { actor_id: "partner_a" }, scope, params: { id }, body }) as any
const response = () => {
  const res: any = { status: jest.fn(() => res), json: jest.fn() }
  return res
}

beforeEach(() => {
  run.mockReset()
  run.mockResolvedValue({ result: [{ id: "apk_a" }] })
  for (const wf of workflows) {
    wf.mockReset()
    wf.mockReturnValue({ run })
  }
  ;(getPartnerFromAuthContext as jest.Mock).mockResolvedValue({ id: "partner_a" })
})

describe("a key shared with another store", () => {
  it("can be read", async () => {
    const res = response()
    await getKey(request("apk_shared"), res)
    expect(res.json).toHaveBeenCalledWith({ api_key: expect.objectContaining({ id: "apk_shared" }) })
  })

  it("cannot be renamed", async () => {
    await expect(updateKey(request("apk_shared", { title: "x" }), response())).rejects.toMatchObject({
      type: "not_allowed",
    })
    expect(run).not.toHaveBeenCalled()
  })

  it("cannot be revoked", async () => {
    await expect(revokeKey(request("apk_shared"), response())).rejects.toMatchObject({ type: "not_allowed" })
    expect(run).not.toHaveBeenCalled()
  })

  it("cannot be deleted", async () => {
    await expect(deleteKey(request("apk_shared"), response())).rejects.toMatchObject({ type: "not_allowed" })
    expect(run).not.toHaveBeenCalled()
  })

  it("cannot have its channels changed, even to drop the partner's own", async () => {
    await expect(
      changeChannels(request("apk_shared", { remove: ["sc_a"] }), response())
    ).rejects.toMatchObject({ type: "not_allowed" })
    expect(run).not.toHaveBeenCalled()
  })
})

describe("another partner's key", () => {
  it.each([
    ["read", () => getKey(request("apk_b"), response())],
    ["renamed", () => updateKey(request("apk_b", { title: "x" }), response())],
    ["revoked", () => revokeKey(request("apk_b"), response())],
    ["deleted", () => deleteKey(request("apk_b"), response())],
    ["re-channelled", () => changeChannels(request("apk_b", { add: ["sc_a"] }), response())],
  ])("cannot be %s", async (_label, call) => {
    await expect(call()).rejects.toMatchObject({ type: "not_found" })
    expect(run).not.toHaveBeenCalled()
  })
})

describe("the partner's own key", () => {
  it("can be renamed, revoked and deleted", async () => {
    await updateKey(request("apk_a", { title: "Renamed" }), response())
    await revokeKey(request("apk_a"), response())
    await deleteKey(request("apk_a"), response())
    // rename + revoke + (revoke-then-delete)
    expect(run).toHaveBeenCalledTimes(4)
  })

  it("cannot be given a channel that is not the partner's", async () => {
    await expect(changeChannels(request("apk_a", { add: ["sc_b"] }), response())).rejects.toMatchObject({
      type: "not_found",
    })
    expect(run).not.toHaveBeenCalled()
  })

  it("cannot have a channel that is not the partner's named for removal", async () => {
    await expect(changeChannels(request("apk_a", { remove: ["sc_b"] }), response())).rejects.toMatchObject({
      type: "not_found",
    })
    expect(run).not.toHaveBeenCalled()
  })

  it("can swap its own channel", async () => {
    await changeChannels(request("apk_a", { add: ["sc_a"], remove: ["sc_a"] }), response())
    expect(run).toHaveBeenCalledWith({ input: { id: "apk_a", add: ["sc_a"], remove: ["sc_a"] } })
  })
})
