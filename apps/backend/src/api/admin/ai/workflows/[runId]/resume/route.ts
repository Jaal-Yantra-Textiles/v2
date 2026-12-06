/**
 * @file Admin API route for resuming suspended AI workflows
 * @description Provides endpoints for resuming Human-In-The-Loop (HITL) workflows that require user input
 * @module API/Admin/AI/Workflows
 */

/**
 * @typedef {Object} ResumeWorkflowInput
 * @property {string} [step] - The step ID to resume from (defaults to "confirm-selection")
 * @property {Object} [resumeData] - Data to provide for resuming the workflow
 * @property {Object} [resumeData.context] - Contextual data for the workflow
 * @property {Object} [resumeData.context.auth_headers] - Authentication headers to include
 * @property {string} [resumeData.context.auth_headers.authorization] - Authorization header
 * @property {string} [resumeData.context.auth_headers.cookie] - Cookie header
 */

/**
 * @typedef {Object} SuspendedWorkflowResponse
 * @property {string} status - Workflow status ("suspended")
 * @property {string} runId - The workflow run ID
 * @property {Object} suspendPayload - Payload containing data needed for the next step
 * @property {string} message - Human-readable message about the suspension
 */

/**
 * @typedef {Object} CompletedWorkflowResponse
 * @property {string} status - Workflow status ("completed")
 * @property {string} [reply] - AI-generated summary of the workflow results
 * @property {string} [tip] - Concise summary of key metrics from the workflow
 * @property {Object} result - The final workflow output
 * @property {Object} [meta] - Additional metadata from the workflow
 * @property {Object} [error] - Any error that occurred during workflow execution
 */

/**
 * @typedef {Object} WorkflowErrorResponse
 * @property {string} message - Error message
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
    ContainerRegistrationKeys,
    Modules,
    TransactionHandlerType,
} from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"

import { generalChatAgent } from "../../../../../../mastra/agents"
import {
    CONFIRM_SELECTION_STEP_ID,
    confirmSelectionResumeSchema,
    MULTI_STEP_API_REQUEST_WORKFLOW_ID,
    readSuspendPayload,
} from "../../../../../../workflows/ai/multi-step-api-request"

/**
 * POST /admin/ai/workflows/:runId/resume
 * 
 * Resume a suspended HITL workflow with user input.
 *
 * The run waits at the async `confirm-selection` step of the Medusa
 * `multi-step-api-request` workflow; resuming completes that step with the
 * user's choice (`setStepSuccess`) and runs the rest. State lives in the
 * workflow engine, keyed by the run id (= transaction id).
 */

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
    const { runId } = req.params
    const { step, resumeData } = req.body as { step?: string; resumeData?: any }

    try {
        const workflowEngine: any = req.scope.resolve(Modules.WORKFLOW_ENGINE)
        const stepId = step || CONFIRM_SELECTION_STEP_ID

        const fullResumeData = {
            ...(resumeData || {}),
            context: {
                ...((resumeData as any)?.context || {}),
                auth_headers: {
                    authorization: req.headers.authorization,
                    cookie: req.headers.cookie,
                },
            },
        }

        // Mastra validated resume data against the step's resumeSchema.
        const parsedResume = confirmSelectionResumeSchema.safeParse(fullResumeData)
        if (!parsedResume.success) {
            const lines = parsedResume.error.issues
                .map((e) => `- ${e.path?.join(".")}: ${e.message}`)
                .join("\n")
            throw new Error(`Step resume data validation failed: \n${lines}`)
        }

        // Not confirmed: Mastra re-ran the step, which suspended again with the
        // same options. Leave the run waiting and hand the options back.
        if (!parsedResume.data.confirmed) {
            const waiting = await workflowEngine.getRunningTransaction(
                MULTI_STEP_API_REQUEST_WORKFLOW_ID,
                runId
            )
            return res.json({
                status: "suspended",
                runId,
                suspendPayload: readSuspendPayload(waiting?.getContext?.()),
                message: "Workflow paused again for user input",
            })
        }

        const { transaction, result } = await workflowEngine.setStepSuccess({
            idempotencyKey: {
                action: TransactionHandlerType.INVOKE,
                transactionId: runId,
                stepId,
                workflowId: MULTI_STEP_API_REQUEST_WORKFLOW_ID,
            },
            stepResponse: new StepResponse(parsedResume.data),
            options: { container: req.scope },
        })

        // Check if workflow is still waiting
        if (transaction && !transaction.hasFinished()) {
            return res.json({
                status: "suspended",
                runId,
                suspendPayload: readSuspendPayload(transaction.getContext()),
                message: "Workflow paused again for user input",
            })
        }

        const workflowOutput = result as any
        const finalData = (workflowOutput as any)?.result ?? workflowOutput

        let reply: string | undefined
        let tip: string | undefined
        try {
            const orders = Array.isArray((finalData as any)?.orders) ? (finalData as any).orders : undefined
            if (orders) {
                try {
                    const total = orders.length
                    const byStatus = new Map<string, number>()
                    const byFulfillment = new Map<string, number>()
                    const byPayment = new Map<string, number>()

                    for (const o of orders) {
                        const s = String(o?.status || "unknown")
                        const f = String(o?.fulfillment_status || "unknown")
                        const p = String(o?.payment_status || "unknown")
                        byStatus.set(s, (byStatus.get(s) || 0) + 1)
                        byFulfillment.set(f, (byFulfillment.get(f) || 0) + 1)
                        byPayment.set(p, (byPayment.get(p) || 0) + 1)
                    }

                    const top = (m: Map<string, number>) => {
                        const entries = Array.from(m.entries()).sort((a, b) => b[1] - a[1])
                        return entries.slice(0, 2).map(([k, v]) => `${v} ${k}`)
                    }

                    tip = [
                        `${total} orders`,
                        ...top(byStatus),
                        ...top(byFulfillment),
                        ...top(byPayment),
                    ].filter(Boolean).join(" • ")
                } catch {
                    tip = undefined
                }

                const compact = orders.slice(0, 25).map((o: any) => {
                    const items = Array.isArray(o?.items) ? o.items.slice(0, 30).map((it: any) => ({
                        title: it?.title || it?.product_title || it?.variant_title || it?.product?.title,
                        quantity: it?.quantity,
                        unit_price: it?.unit_price,
                    })) : []

                    return {
                        id: o?.id,
                        display_id: o?.display_id,
                        status: o?.status,
                        fulfillment_status: o?.fulfillment_status,
                        payment_status: o?.payment_status,
                        created_at: o?.created_at,
                        currency_code: o?.currency_code,
                        total: o?.total,
                        items,
                    }
                })

                const prompt =
                    "Summarize these ecommerce orders for an admin user. " +
                    "Write a long-form but readable summary. Include: total number of orders, " +
                    "each order's display_id (or id), current status/payment/fulfillment status, " +
                    "and a short list of items (title + quantity). " +
                    "If values are missing, skip them. Output plain text, no JSON. " +
                    "End with a section 'Next actions:' containing 3 bullet suggestions for what the admin can do next.\n\n" +
                    JSON.stringify({ count: (finalData as any)?.count, orders: compact }, null, 2)

                const gen = await (generalChatAgent as any).generate(prompt)
                reply = typeof gen?.text === "string" ? gen.text : (typeof gen === "string" ? gen : undefined)
            }
        } catch {
            reply = undefined
        }

        return res.json({
            status: "completed",
            reply,
            tip,
            result: finalData,
            meta: (workflowOutput as any)?.meta,
            error: (workflowOutput as any)?.error,
        })
    } catch (error: any) {
        const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
        logger.error(`[HITL Resume] Error: ${error}`)
        return res.status(500).json({
            message: error?.message || "Workflow resume failed",
        })
    }
}
