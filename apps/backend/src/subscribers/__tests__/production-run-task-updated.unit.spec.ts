import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { TASKS_MODULE } from "../../modules/tasks"
import { finishRunWhenStepsDone } from "../../workflows/production-runs/lib/finish-run-when-steps-done"
import handler from "../production-run-task-updated"

jest.mock("../../workflows/production-runs/lib/finish-run-when-steps-done", () => ({
  finishRunWhenStepsDone: jest.fn(async () => ({ result: "finished" })),
}))

const finish = finishRunWhenStepsDone as unknown as jest.Mock

const tick = (retrieveTask: jest.Mock) => {
  const logger = { info: jest.fn(), warn: jest.fn() }
  // The search index has not caught up: it knows no such step.
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.LOGGER]: logger,
    [ContainerRegistrationKeys.QUERY]: { index: jest.fn(async () => ({ data: [] })) },
    [TASKS_MODULE]: { retrieveTask },
  }
  const container: any = { resolve: (key: string) => services[key] }
  return handler({ event: { name: "tasks.task.updated", data: { id: "task_1" } }, container } as any).then(() => logger)
}

describe("a step of a production run is ticked", () => {
  beforeEach(() => finish.mockClear())

  it("finishes the run even when the search index does not have the step yet", async () => {
    await tick(jest.fn(async () => ({ id: "task_1", metadata: { production_run_id: "run_1" } })))
    expect(finish).toHaveBeenCalledTimes(1)
    expect(finish.mock.calls[0][1]).toBe("run_1")
  })

  it("leaves a task that belongs to no run alone", async () => {
    await tick(jest.fn(async () => ({ id: "task_1", metadata: null })))
    expect(finish).not.toHaveBeenCalled()
  })

  it("says so when the step cannot be read, and does not throw", async () => {
    const logger = await tick(jest.fn(async () => { throw new Error("task gone") }))
    expect(finish).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("task gone"))
  })
})
