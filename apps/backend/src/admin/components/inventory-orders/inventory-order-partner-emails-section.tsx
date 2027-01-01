import { Badge, Container, Heading, Text } from "@medusajs/ui";
import { Link } from "react-router-dom";

import { useInventoryOrderActivities } from "../../hooks/api/inventory-orders";
import { partnerEmailRow } from "./partner-email-row";

/**
 * What the partner wrote back to the order email (lib/partner-order-reply.ts).
 * A reply is a note for a person: it has changed nothing on the order. Shown
 * newest first. Nothing is rendered while there is no reply.
 */

const formatWhen = (value: string) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const InventoryOrderPartnerEmailsSection = ({ orderId }: { orderId: string }) => {
  const { activities } = useInventoryOrderActivities(orderId, { kind: "partner_email_reply", limit: 50 });
  const rows = (activities ?? []).map(partnerEmailRow);
  if (!rows.length) return null;

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Partner emails</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Replies to the order email. A reply changes nothing on the order by itself.
          </Text>
        </div>
        <Badge size="2xsmall">{rows.length}</Badge>
      </div>
      {rows.map((r) => (
        <div key={r.id} className="flex flex-col gap-y-2 px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Text size="small" weight="plus">{r.from}</Text>
              {!r.senderKnown && (
                <Badge size="2xsmall" color="orange">Not on the partner's account</Badge>
              )}
            </div>
            <Text size="xsmall" className="text-ui-fg-muted">{formatWhen(r.when)}</Text>
          </div>
          <Text size="small" className="whitespace-pre-wrap break-words">
            {r.text || "No text in this reply."}
          </Text>
          {r.attachments.length > 0 && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              Files (kept in the mailbox, not here): {r.attachments.join(", ")}
            </Text>
          )}
          {r.inboundEmailId && (
            <Link to={`/settings/inbound-emails/${r.inboundEmailId}`} className="txt-compact-small text-ui-fg-interactive">
              Open the full email
            </Link>
          )}
        </div>
      ))}
    </Container>
  );
};
