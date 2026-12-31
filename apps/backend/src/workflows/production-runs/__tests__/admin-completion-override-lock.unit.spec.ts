import { Modules } from "@medusajs/framework/utils"

import { PRODUCTION_POLICY_MODULE } from "../../../modules/production_policy"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import {
  applyAdminCompletionOverride,
  undoAdminCompletionOverride,
} from "../admin-complete-production-run"

/**
 * Staff press Complete while the partner's own completion is landing. The
 * partner's completion holds the run's lock, so by the time ours is let in the
 * run is already completed. We must see that, and leave it completed.
 */
const setup = (whileWaitingForTheLock: (run: any) => void) => {
  const run: any = {
    id: "run_1",
    partner_id: "partner_1",
    status: "sent_to_partner",
    started_at: null,
    finished_at: null,
  }
  const lockKeys: string[] = []
  const services: Record<string, any> = {
    [PRODUCTION_RUNS_MODULE]: {
      retrieveProductionRun: async () => ({ ...run }),
      updateProductionRuns: jest.fn(async (patch: any) => Object.assign(run, patch)),
    },
    [PRODUCTION_POLICY_MODULE]: {
      getPolicyConfig: async () => ({
        transitions: { accept_from: ["sent_to_partner"], complete_work_from: ["in_progress"] },
      }),
    },
    [Modules.LOCKING]: {
      execute: async (key: string, job: () => Promise<unknown>) => {
        lockKeys.push(key)
        whileWaitingForTheLock(run)
        return job()
      },
    },
  }
  return {
    run,
    lockKeys,
    update: services[PRODUCTION_RUNS_MODULE].updateProductionRuns,
    container: { resolve: (key: string) => services[key] },
  }
}

const input = { production_run_id: "run_1", partner_id: "partner_1" }

describe("admin completion override, against a completion already in flight", () => {
  it("promotes the run under the lock the completion itself uses", async () => {
    const t = setup(() => undefined)
    const result = await applyAdminCompletionOverride(input, t.container)
    expect(result.applied).toBe(true)
    expect(t.run.status).toBe("in_progress")
    expect(t.lockKeys).toEqual(["production-run-complete:run_1"])
  })

  it("does not reopen a run completed while it waited", async () => {
    const t = setup((run) => {
      run.status = "completed"
    })
    await expect(applyAdminCompletionOverride(input, t.container)).rejects.toThrow(/already completed/)
    expect(t.update).not.toHaveBeenCalled()
    expect(t.run.status).toBe("completed")
  })

  it("does not undo its change over a completion that landed while it waited", async () => {
    const t = setup((run) => {
      run.status = "completed"
    })
    await undoAdminCompletionOverride(
      { id: "run_1", status: "sent_to_partner", started_at: null, finished_at: null, finish_notes: null },
      t.container
    )
    expect(t.update).not.toHaveBeenCalled()
    expect(t.run.status).toBe("completed")
  })
})
