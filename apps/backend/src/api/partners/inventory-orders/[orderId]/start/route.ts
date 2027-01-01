/**
 * @file Partner API route for starting inventory orders
 * @description Provides endpoints for partners to start processing assigned inventory orders in the JYT Commerce platform
 * @module API/Partners/InventoryOrders
 */

/**
 * @typedef {Object} InventoryOrderStartResponse
 * @property {string} message - Success message
 * @property {Object} order - The updated inventory order object
 * @property {string} order.id - The inventory order ID
 * @property {string} order.status - The updated status (Processing)
 * @property {Object} order.metadata - Additional order metadata
 * @property {string} order.metadata.partner_started_at - ISO timestamp when partner started processing
 * @property {string} order.metadata.partner_status - Current partner status
 * @property {Object} workflowResult - Result from the workflow step completion
 */

/**
 * Start processing an assigned inventory order
 * @route POST /partners/inventory-orders/:orderId/start
 * @group InventoryOrder - Operations related to inventory orders
 * @param {string} orderId.path.required - The ID of the inventory order to start
 * @returns {InventoryOrderStartResponse} 200 - Order started successfully
 * @throws {MedusaError} 400 - Order is not in a state that can be started
 * @throws {MedusaError} 400 - Order is not assigned to a partner workflow
 * @throws {MedusaError} 401 - Partner authentication required
 * @throws {MedusaError} 404 - Inventory order not found
 * @throws {MedusaError} 500 - Failed to update inventory order or workflow
 *
 * @example request
 * POST /partners/inventory-orders/invord_123456789/start
 *
 * @example response 200
 * {
 *   "message": "Order started successfully",
 *   "order": {
 *     "id": "invord_123456789",
 *     "status": "Processing",
 *     "metadata": {
 *       "partner_started_at": "2023-11-15T14:30:00Z",
 *       "partner_status": "started",
 *       "transaction_id": "txn_987654321"
 *     }
 *   },
 *   "workflowResult": {
 *     "stepId": "await-order-start",
 *     "status": "completed",
 *     "timestamp": "2023-11-15T14:30:01Z"
 *   }
 * }
 *
 * @example response 400
 * {
 *   "error": "Order is not in a state that can be started",
 *   "currentStatus": "Completed",
 *   "expectedStatus": "Pending"
 * }
 *
 * @example response 401
 * {
 *   "error": "Partner authentication required"
 * }
 *
 * @example response 404
 * {
 *   "error": "Inventory order not found"
 * }
 *
 * @example response 500
 * {
 *   "error": "Failed to update inventory order",
 *   "details": ["Database connection error"]
 * }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { startInventoryOrderAsPartner } from "../../../../../lib/inventory-order-partner-start";
import { getPartnerFromAuthContext, assertPartnerOwnsInventoryOrder } from "../../../helpers";

export async function POST(
    req: AuthenticatedMedusaRequest,
    res: MedusaResponse
) {
    const orderId = req.params.orderId;
    
    // Get the authenticated partner using the same pattern as details route
    if (!req.auth_context?.actor_id) {
        return res.status(401).json({
            error: "Partner authentication required"
        });
    }

    const partner = await getPartnerFromAuthContext(req.auth_context, req.scope);
    if (!partner) {
        return res.status(401).json({
            error: "Partner authentication required"
        });
    }
    // #778 C1 — ownership guard: this order must belong to the acting partner.
    // Throws NOT_FOUND (→404) otherwise; closes the IDOR.
    await assertPartnerOwnsInventoryOrder(req.scope, orderId, partner.id);

    // The start itself lives in src/lib: the no-sign-in order link (the email's
    // Confirm button) runs the very same code.
    const started = await startInventoryOrderAsPartner(req.scope, orderId);
    if (!started.ok) {
        return res.status(started.status).json(started.body);
    }
    res.status(200).json({
        message: "Order started successfully",
        order: started.order,
        workflowResult: started.workflowResult
    });
}
