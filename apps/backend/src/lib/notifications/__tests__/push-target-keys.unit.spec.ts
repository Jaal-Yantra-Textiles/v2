import { pushTargetKeys } from "../create-partner-notification"
import { enquiryInviteAppNotice } from "../../enquiry-supplier-notice"
import { taskAssignedNotice } from "../../../workflows/tasks/create-task-assignment"

describe("what a tapped push needs to open the right screen", () => {
  it("adds the named id key the phone apps already read", () => {
    expect(pushTargetKeys({ resource_type: "production_run", resource_id: "prod_1", trigger_type: "estimate_accepted" })).toEqual({
      trigger_type: "estimate_accepted",
      resource_type: "production_run",
      resource_id: "prod_1",
      production_run_id: "prod_1",
    })
    expect(pushTargetKeys({ resource_type: "inventory_order", resource_id: "inv_1" })).toMatchObject({ inventory_order_id: "inv_1" })
  })

  it("carries the type and id of anything else, with no made-up named key", () => {
    expect(pushTargetKeys({ resource_type: "design_inquiry", resource_id: "di_1" })).toEqual({
      resource_type: "design_inquiry",
      resource_id: "di_1",
    })
  })

  it("says nothing about a resource it was not given", () => {
    expect(pushTargetKeys({ resource_type: "task" })).toEqual({})
    expect(pushTargetKeys({})).toEqual({})
  })
})

describe("bell and push copy for asks that used to be silent", () => {
  it("a quote invite names the producer and the ask, and links to the request", () => {
    expect(enquiryInviteAppNotice({ id: "enq_1", title: "Pashmina stoles", quantity: 5 }, "Oshen")).toEqual({
      title: "New buying request",
      description: "Oshen is looking for 5 × Pashmina stoles. Send them a quote.",
      url: "/orders/enquiries/enq_1",
      resource_type: "quote_enquiry",
      resource_id: "enq_1",
      trigger_type: "quote_enquiry_invite",
    })
    expect(enquiryInviteAppNotice({ id: "enq_2", title: "Silk" }, null).description).toBe(
      "A producer we work with is looking for Silk. Send them a quote."
    )
  })

  it("a task uses its title, and a short description or a plain fallback", () => {
    expect(taskAssignedNotice({ id: "task_1", title: "Send swatch photos", description: "  Three photos.  " })).toMatchObject({
      title: "New task: Send swatch photos",
      description: "Three photos.",
      url: "/tasks/task_1",
    })
    const bare = taskAssignedNotice({ id: "task_2" })
    expect(bare.title).toBe("New task for you")
    expect(bare.description).toBe("Open it to see what is needed.")
    expect(taskAssignedNotice({ id: "t", description: "x".repeat(400) }).description).toHaveLength(160)
  })
})
