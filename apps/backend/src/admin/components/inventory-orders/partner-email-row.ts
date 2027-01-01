/** One saved reply of a partner, as the admin order page shows it. No imports, so it is unit-tested directly. */
type ActivityRow = {
  id: string;
  occurred_at: string;
  summary?: string | null;
  payload?: Record<string, any> | null;
};

export type PartnerEmailRow = {
  id: string;
  when: string;
  from: string;
  /** False: the address is not one of the partner's. Anyone can type a From address. */
  senderKnown: boolean;
  text: string;
  attachments: string[];
  inboundEmailId: string | null;
};

/** PURE. A timeline row as this section shows it. */
export const partnerEmailRow = (a: ActivityRow): PartnerEmailRow => {
  const p = a.payload ?? {};
  const files = Array.isArray(p.attachments) ? p.attachments.map((n: unknown) => String(n)).filter(Boolean) : [];
  return {
    id: a.id,
    when: a.occurred_at,
    from: String(p.from || "No address"),
    // Rows saved before the sender was checked carry no flag: not claimed either way.
    senderKnown: p.sender_known !== false,
    text: String(p.text ?? "").trim() || (typeof p.text === "string" ? "" : String(a.summary ?? "")),
    attachments: files,
    inboundEmailId: typeof p.inbound_email_id === "string" ? p.inbound_email_id : null,
  };
};
