/**
 * @file Admin API route for triggering multi-step HITL workflows
 * @description Provides endpoints for initiating complex AI workflows that may require human-in-the-loop intervention
 * @module API/Admin/AI/Workflows
 */

/**
 * @typedef {Object} MultiStepWorkflowInput
 * @property {string} [message] - The initial message or query to process
 * @property {string} [threadId] - Optional thread identifier for conversation context
 * @property {Object} [context] - Additional context data for the workflow
 * @property {Object} [context.auth_headers] - Authentication headers to pass through
 * @property {string} [context.auth_headers.authorization] - Authorization header
 * @property {string} [context.auth_headers.cookie] - Cookie header
 */

/**
 * @typedef {Object} WorkflowSuspendedResponse
 * @property {string} status - Always "suspended" when workflow is paused
 * @property {string} runId - Unique identifier for the workflow run
 * @property {Object} suspendPayload - Data required for resuming the workflow
 * @property {string} message - Human-readable status message
 */

/**
 * @typedef {Object} WorkflowCompletedResponse
 * @property {string} status - Always "completed" when workflow finishes
 * @property {Object} result - The output data from the workflow execution
 */

/**
 * Trigger multi-step HITL workflow for complex API requests
 * @route POST /admin/ai/workflows/multi-step
 * @group AI Workflows - Operations related to AI workflows
 * @param {MultiStepWorkflowInput} request.body.required - Workflow input data
 * @returns {WorkflowSuspendedResponse} 200 - Workflow suspended for user input
 * @returns {WorkflowCompletedResponse} 200 - Workflow completed successfully
 * @throws {MedusaError} 500 - Workflow execution failed
 *
 * @example request
 * POST /admin/ai/workflows/multi-step
 * {
 *   "message": "Process this complex order with special requirements",
 *   "threadId": "thread_abc123",
 *   "context": {
 *     "orderId": "order_789xyz",
 *     "customerId": "cust_456def",
 *     "auth_headers": {
 *       "authorization": "Bearer token123",
 *       "cookie": "session=abc123"
 *     }
 *   }
 * }
 *
 * @example response 200 (suspended)
 * {
 *   "status": "suspended",
 *   "runId": "run_1a2b3c4d",
 *   "suspendPayload": {
 *     "requiredAction": "human_approval",
 *     "data": {
 *       "orderId": "order_789xyz",
 *       "reason": "Special handling required"
 *     }
 *   },
 *   "message": "Workflow paused for user input"
 * }
 *
 * @example response 200 (completed)
 * {
 *   "status": "completed",
 *   "result": {
 *     "processed": true,
 *     "orderId": "order_789xyz",
 *     "actionsTaken": ["verified_address", "applied_discount"],
 *     "timestamp": "2023-11-15T14:30:00Z"
 *   }
 * }
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { v4 as uuidv4 } from "uuid"

import {
    multiStepApiRequestWorkflow,
    readSuspendPayload,
} from "../../../../../workflows/ai/multi-step-api-request"

/**
 * POST /admin/ai/workflows/multi-step
 * 
 * Trigger multi-step HITL workflow for complex API requests
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
    const { message, threadId, context } = req.body as { message?: string; threadId?: string; context?: any }

    try {
        const runId = uuidv4()

        // The run id IS the Medusa transaction id — the resume route completes
        // the waiting step by it. State lives in the workflow engine, so no
        // in-process run registry is needed.
        const { transaction, result } = await multiStepApiRequestWorkflow(req.scope).run({
            input: {
                message: message || "",
                threadId,
                context: {
                    ...(context || {}),
                    auth_headers: {
                        authorization: req.headers.authorization,
                        cookie: req.headers.cookie,
                    },
                },
            },
            context: { transactionId: runId },
        })

        // If workflow is waiting for the user, return suspension info
        if (!transaction.hasFinished()) {
            return res.json({
                status: "suspended",
                runId,
                suspendPayload: readSuspendPayload(transaction.getContext()),
                message: "Workflow paused for user input",
            })
        }

        // Workflow completed immediately (no suspension)
        return res.json({
            status: "completed",
            result,
        })
    } catch (error: any) {
        const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
        logger.error(`[HITL Trigger] Error: ${error}`)
        return res.status(500).json({
            message: error?.message || "Workflow execution failed",
        })
    }
}
