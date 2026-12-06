/**
 * #2771 — a task made from a template keeps what the CALLER sent.
 *
 * `createTaskWorkflow` with `template_names` (no parent/child) handed the
 * service `{ originalInput, template_ids }`, which never unwrapped
 * `originalInput`: metadata, dates and status were dropped and the task carried
 * only the template's fields. Sending an inventory order to a partner lost
 * `workflow_type: "partner_assignment"`, so the partner view found no workflow
 * tasks. The send-to-partner spec never saw it because its templates carry
 * `workflow_type` themselves; prod's carry only `{ type: "default" }` — as here.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/task-template-keeps-caller-fields
 */
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { createTaskWorkflow } from "../../src/workflows/tasks/create-task"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  /** A template shaped like prod's partner-order-* rows: its own metadata only `{ type: "default" }`. */
  const template = async (name: string) =>
    (getContainer().resolve(TASKS_MODULE) as any).createTaskTemplates({
      name,
      description: `Template ${name}`,
      priority: "medium",
      eventable: false,
      notifiable: false,
      metadata: { type: "default" },
    })

  it("the workflow keeps the caller's metadata, end date and status on a templated task", async () => {
    const name = `tmpl-direct-${Date.now().toString(36)}`
    const tpl = await template(name)
    const end = new Date("2027-01-15T10:00:00.000Z")
    const { result } = await createTaskWorkflow(getContainer()).run({
      input: {
        title: "ignored — the template names it",
        template_names: [name],
        status: "accepted",
        end_date: end,
        metadata: { workflow_type: "partner_assignment", inventory_order_id: "inv_test", partner_id: "p_test" },
      } as any,
    })
    const made: any = (result as any).withTemplates
    const task = Array.isArray(made) ? made[0] : made
    const row: any = await (getContainer().resolve(TASKS_MODULE) as any).retrieveTask(task.id)
    expect(row.title).toBe(name)
    expect(row.status).toBe("accepted")
    expect(new Date(row.end_date).toISOString()).toBe(end.toISOString())
    // The caller's keys land, merged over the template's, with the template recorded.
    expect(row.metadata).toMatchObject({
      type: "default",
      workflow_type: "partner_assignment",
      inventory_order_id: "inv_test",
      partner_id: "p_test",
      template_id: tpl.id,
      template_name: name,
    })
    expect(row.metadata.originalInput).toBeUndefined()
  })

  it("POST /admin/partners/:id/tasks with a template keeps the admin's metadata and dates", async () => {
    const container = getContainer()
    await createAdminUser(container)
    const adminHeaders = await getAuthHeaders(api)
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({
      name: "Template task partner",
      handle: `tmpl-partner-${Date.now().toString(36)}`,
    })
    const name = `tmpl-route-${Date.now().toString(36)}`
    await template(name)
    const res = await api.post(
      `/admin/partners/${partner.id}/tasks`,
      {
        title: "Use the template",
        template_names: [name],
        end_date: "2027-02-01T00:00:00.000Z",
        metadata: { note_for_partner: "bring samples", source: "admin" },
      },
      adminHeaders
    )
    expect(res.status).toBe(200)
    const made: any = res.data.task
    const taskId = Array.isArray(made) ? made[0].id : made.id
    const row: any = await (container.resolve(TASKS_MODULE) as any).retrieveTask(taskId)
    expect(row.metadata).toMatchObject({ note_for_partner: "bring samples", source: "admin", template_name: name })
    expect(new Date(row.end_date).toISOString()).toBe("2027-02-01T00:00:00.000Z")
  })
})
