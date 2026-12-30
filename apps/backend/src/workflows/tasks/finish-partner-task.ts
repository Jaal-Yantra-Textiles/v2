import { isJytTask } from "../../lib/task-done-by"
import {
  ContainerRegistrationKeys,
  Modules,
  TransactionHandlerType,
} from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { IWorkflowEngineService } from "@medusajs/types"
import TaskService from "../../modules/tasks/service"
import { TASKS_MODULE } from "../../modules/tasks"
import { Status } from "./create-task"
import { updateTaskStep } from "./update-task"
import { runTaskAssignmentWorkflow } from "./run-task-assignment"
import { assertCheckTaskFinishable, onEstimateJobTaskCompleted } from "../design-inquiries/estimate-job-quality-check"
import { onRunReworkTaskCompleted } from "../production-runs/lib/run-quality-failures"

export type FinishPartnerTaskInput = {
  task_id: string
  cost?: {
    actual_cost?: number
    cost_type?: "per_unit" | "total"
    cost_currency?: string
  }
}

// Marks all workflow_config.steps on the task metadata as "completed" and
// returns the prior metadata so the compensator can restore it on failure.
const markTaskStepsCompletedStep = createStep(
  "finish-partner-task-mark-steps-completed",
  async (input: { task_id: string }, { container }) => {
    const taskService: TaskService = container.resolve(TASKS_MODULE)
    const prior = await taskService.retrieveTask(input.task_id)
    const priorMetadata = ((prior as any)?.metadata || {}) as Record<string, any>

    const workflowConfig = { ...(priorMetadata.workflow_config || {}) } as Record<string, any>
    const steps = Array.isArray(workflowConfig.steps) ? workflowConfig.steps : []

    if (!steps.length) {
      return new StepResponse({ skipped: true }, { task_id: input.task_id, priorMetadata })
    }

    const nextMetadata: Record<string, any> = {
      ...priorMetadata,
      workflow_config: {
        ...workflowConfig,
        steps: steps.map((s: any) => ({ ...s, status: "completed" })),
      },
    }

    await taskService.updateTasks({ id: input.task_id, metadata: nextMetadata })
    return new StepResponse({ skipped: false }, { task_id: input.task_id, priorMetadata })
  },
  async (compensationInput, { container }) => {
    if (!compensationInput) return
    const taskService: TaskService = container.resolve(TASKS_MODULE)
    await taskService.updateTasks({
      id: compensationInput.task_id,
      metadata: compensationInput.priorMetadata,
    })
  }
)

// Completing a parent task implies its remaining subtasks are done too —
// mirror of complete-partner-subtask's child→parent cascade.
const completeOpenSubtasksStep = createStep(
  "finish-partner-task-complete-subtasks",
  async (input: { task_id: string }, { container }) => {
    const taskService: TaskService = container.resolve(TASKS_MODULE)
    const parent = await taskService.retrieveTask(input.task_id, {
      relations: ["subtasks"],
    })
    const subtasks = Array.isArray((parent as any)?.subtasks)
      ? (parent as any).subtasks
      : []
    // A JYT step is never completed on the partner's behalf (lib/task-done-by).
    const open = subtasks.filter(
      (s: any) => s && s.status !== "completed" && s.status !== "cancelled" && !isJytTask(s)
    )
    if (!open.length) {
      return new StepResponse({ completed_subtask_ids: [] as string[] }, [])
    }

    const prior = open.map((s: any) => ({
      id: s.id,
      status: s.status,
      completed_at: s.completed_at ?? null,
    }))

    await taskService.updateTasks(
      open.map((s: any) => ({
        id: s.id,
        status: "completed",
        completed_at: new Date(),
      }))
    )

    return new StepResponse(
      { completed_subtask_ids: open.map((s: any) => s.id) as string[] },
      prior
    )
  },
  async (prior: Array<{ id: string; status: any; completed_at: Date | null }> | undefined, { container }) => {
    if (!prior?.length) return
    const taskService: TaskService = container.resolve(TASKS_MODULE)
    await taskService.updateTasks(
      prior.map((p) => ({
        id: p.id,
        status: p.status,
        completed_at: p.completed_at,
      }))
    )
  }
)

// Signals the run-task-assignment "await-task-finish" gate if the task has a
// transaction_id. Swallows all engine errors — it's expected to fail when the
// parent workflow has already completed or was cancelled.
const signalTaskFinishGateStep = createStep(
  "finish-partner-task-signal-gate",
  async (input: { updatedTasks: any[] }, { container }) => {
    const updatedTask = Array.isArray(input.updatedTasks) ? input.updatedTasks[0] : input.updatedTasks
    const txId = updatedTask?.transaction_id
    if (!txId) return new StepResponse({ signaled: false })

    const engineService = container.resolve(
      Modules.WORKFLOW_ENGINE
    ) as IWorkflowEngineService

    try {
      await engineService.setStepSuccess({
        idempotencyKey: {
          action: TransactionHandlerType.INVOKE,
          transactionId: txId,
          stepId: "await-task-finish",
          workflowId: runTaskAssignmentWorkflow.getName(),
        },
        stepResponse: new StepResponse(updatedTask, updatedTask.id),
      })
      return new StepResponse({ signaled: true })
    } catch {
      return new StepResponse({ signaled: false })
    }
  }
)

/** First of all: a sample's check is not finished before the sample was counted in. */
const assertCheckTaskFinishableStep = createStep("finish-partner-task-assert-check", async (input: { task_id: string }, { container }) => {
  await assertCheckTaskFinishable(container, input.task_id)
  return new StepResponse(true)
})

/**
 * #2753 QC — a producer finishing their "Maker job quality check" makes the
 * job's balance payable right away; a maker finishing their "Maker job rework"
 * gives the producer a new check (the task-updated subscriber is the fallback
 * for other paths). A no-op for every other task.
 */
const recordEstimateJobQualityCheckStep = createStep(
  "finish-partner-task-record-estimate-job-qc",
  async (input: { task_id: string }, { container }) => {
    const out = await onEstimateJobTaskCompleted(container, input.task_id)
    return new StepResponse(out)
  }
)

/**
 * #3095 — a maker finishing their "Run rework" task: the pieces are reworked
 * and nothing comes off their pay. A no-op for every other task (the
 * task-updated subscriber is the fallback for other paths).
 */
const recordRunReworkStep = createStep(
  "finish-partner-task-record-run-rework",
  async (input: { task_id: string }, { container }) => {
    const out = await onRunReworkTaskCompleted(container, input.task_id)
    return new StepResponse(out)
  }
)

export const finishPartnerTaskWorkflow = createWorkflow(
  {
    name: "finish-partner-task",
    store: true,
  },
  (input: FinishPartnerTaskInput) => {
    assertCheckTaskFinishableStep({ task_id: input.task_id })

    markTaskStepsCompletedStep({ task_id: input.task_id })

    // `input` is a compose-time proxy; runtime conditional logic on its
    // properties (!= null, > 0, conditional spreads) must be wrapped in
    // transform() so it only evaluates when the step graph actually runs.
    const updateInput = transform({ input }, (data) => {
      const cost = data.input.cost || {}
      return {
        id: data.input.task_id,
        update: {
          status: Status.completed,
          completed_at: new Date(),
          ...(cost.actual_cost != null && cost.actual_cost > 0
            ? { actual_cost: cost.actual_cost }
            : {}),
          ...(cost.cost_type ? { cost_type: cost.cost_type } : {}),
          ...(cost.cost_currency ? { cost_currency: cost.cost_currency } : {}),
        },
      }
    })

    const updatedTasks = updateTaskStep(updateInput) as any

    completeOpenSubtasksStep({ task_id: input.task_id })

    signalTaskFinishGateStep({ updatedTasks })

    recordEstimateJobQualityCheckStep({ task_id: input.task_id })

    recordRunReworkStep({ task_id: input.task_id })

    return new WorkflowResponse({ tasks: updatedTasks })
  }
)
