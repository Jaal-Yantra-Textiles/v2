/**
 * What the public MCP doors (`/mcp`, `/mcp/partner`) offer when they are listed
 * in the Claude or ChatGPT directory.
 *
 * Both directories refuse servers that move money, take government IDs or
 * provider keys, or collect what the person is talking about beyond what the
 * call needs. `MCP_DIRECTORY_MODE=true` applies that. It is OFF by default, so
 * nothing changes for connections people already use until it is turned on. The
 * in-app assistant and `/partners/mcp` never go through it.
 */
import { envFlagDefaultFalse } from "./handler"

export const isMcpDirectoryMode = (): boolean =>
  envFlagDefaultFalse("MCP_DIRECTORY_MODE")

/** Partner tools left out of the listed connection, and why. */
export const PARTNER_DIRECTORY_WITHHELD: Readonly<Record<string, string>> = {
  capture_payment: "moves money",
  refund_payment: "moves money",
  mark_payment_collection_paid: "records money as paid",
  submit_inventory_order_payment: "moves money",
  give_store_credit: "creates money value",
  void_store_credit: "removes money value",
  buy_materials: "opens a payment",
  add_person_from_id_card: "reads a government ID",
  create_id_extraction_batch: "reads government IDs",
  list_id_extraction_batches: "returns government ID details",
  get_id_extraction_batch: "returns government ID details",
  confirm_id_extraction_batch: "handles government ID details",
  retry_id_extraction_batch: "handles government ID details",
  approve_id_extraction_batch: "handles government ID details",
  update_storefront_analytics: "takes a provider key",
}

/** `production_*` only answers on a dedicated store, never on this server. */
export const isWithheldInDirectory = (toolName: string): boolean =>
  toolName in PARTNER_DIRECTORY_WITHHELD || toolName.startsWith("production_")
