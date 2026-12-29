/**
 * Is this payment collection a buying request deposit (#2984)?
 *
 * On its own and with no imports, because the PayU and Stripe helpers ask it
 * for every collection that has neither a cart nor an order. On a store
 * instance the quote module is not loaded: the answer is then always no.
 */
export async function depositForCollection(scope: any, collectionId: string): Promise<any | null> {
  // An undefined filter value matches every row.
  if (!collectionId) return null
  const service = scope.resolve("partnerQuote", { allowUnregistered: true })
  if (!service) return null
  const [row] = await service.listPartnerQuoteEnquiryDeposits(
    { payment_collection_id: collectionId },
    { take: 1, relations: ["enquiry"] }
  )
  return row ?? null
}
