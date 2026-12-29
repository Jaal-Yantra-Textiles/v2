/**
 * What a model may send to a tool from the chat: everything but the approval.
 *
 * `confirm: true` means a person said yes, and the person says it on the
 * approval card, which calls POST /partners/mcp itself. The dispatcher cannot
 * tell the two apart, so a model that set `confirm` (pressed by the partner, or
 * by text in an order note) cancelled the order with no card at all.
 */
export const asProposed = (input: unknown): Record<string, unknown> => {
  const { confirm: _confirm, ...rest } = (input ?? {}) as Record<string, unknown>
  return rest
}
