/**
 * We are going to receive the created tasks
 * Then we are also going to receive the design id with partner ID or person ID
 * We are going to then link either of them 
 * These linking will ensure that the tasks are linked to the design
 * Partners and People associated
 */

import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import TaskService from "../../modules/tasks/service"
import { TASKS_MODULE } from "../../modules/tasks"

import PartnerService from "../../modules/partner/service"
import { PARTNER_MODULE } from "../../modules/partner"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { LinkDefinition } from "@medusajs/framework/types"
import type { Link } from "@medusajs/modules-sdk"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"


type AssignTaskWorkFlowInput = {
    taskId: string
    partnerId: string
    /**
     * Tell the partner (bell + phone push). Default true. Pass false only when
     * the caller sends its own message for this task, to avoid telling twice.
     */
    notify?: boolean
}

/** PURE — the bell / push copy for an assigned task. */
export function taskAssignedNotice(task: { id: string; title?: string | null; description?: string | null }) {
    const description = (task.description || "").trim()
    return {
        title: task.title ? `New task: ${task.title}` : "New task for you",
        description: description ? description.slice(0, 160) : "Open it to see what is needed.",
        url: `/tasks/${task.id}`,
        resource_type: "task",
        resource_id: task.id,
        trigger_type: "task_assigned",
    }
}

const validateTaskStep = createStep(
    "validate-task",
    async (input: AssignTaskWorkFlowInput, { container }) => {
        const taskService: TaskService = container.resolve(TASKS_MODULE);
        const task = await taskService.retrieveTask(input.taskId)
        return new StepResponse(task)
    }
)

const validateParnter = createStep(
    "validate-partner",
    async (input: AssignTaskWorkFlowInput, { container }) => {
        const partnerService: PartnerService = container.resolve(PARTNER_MODULE);
        const partner = await partnerService.retrievePartner(input.partnerId)
        return new StepResponse(partner)
    }
)

const linkTaskStep = createStep(
    "link-task",
    async (input: AssignTaskWorkFlowInput, { container }) => {
        const link = container.resolve(ContainerRegistrationKeys.LINK) as Link
        const links: LinkDefinition[] = []

        links.push({
            [PARTNER_MODULE]: {
                partner_id: input.partnerId
            },
            [TASKS_MODULE]: {
                task_id: input.taskId
            },
            data: {
                task_id: input.taskId,
                partner_id: input.partnerId
            }
        })
        
        await link.create(links)
        
        return new StepResponse(links)
    },
    async (links: LinkDefinition[], { container }) => {
        const link = container.resolve(ContainerRegistrationKeys.LINK) as Link
        await link.dismiss(links)
    }
)



/**
 * Before this, an assigned task wrote no bell row and no push: an email went
 * out only when the task was `eventable`, so most tasks reached nobody.
 * Best-effort, once per (task, partner): never fails the assignment.
 */
const notifyAssignedPartnerStep = createStep(
    "notify-assigned-partner",
    async (input: { assignment: AssignTaskWorkFlowInput; task: any }, { container }) => {
        if (input.assignment.notify === false || !input.task?.id) return new StepResponse(false)
        const sent = await createPartnerNotification(container, {
            partner_id: input.assignment.partnerId,
            ...taskAssignedNotice(input.task),
            idempotency_key: `task-assigned:${input.task.id}:${input.assignment.partnerId}`,
        })
        return new StepResponse(sent)
    }
)

export const createTaskAssignmentWorkflow = createWorkflow(
    {
        name: "create-task-assignment-with-claim",
        store: true,
    },
    (input: AssignTaskWorkFlowInput) => {
        const validateTask = validateTaskStep(input);
        const partner = validateParnter(input); 
        const assignedTask = linkTaskStep(input);
        notifyAssignedPartnerStep({ assignment: input, task: validateTask });
        return new WorkflowResponse({
            assignedTask,
        });
    }
)



