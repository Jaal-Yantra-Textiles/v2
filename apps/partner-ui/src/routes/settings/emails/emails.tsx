import { Badge, Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { SectionSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { usePartnerEmailTemplates, type PartnerEmailSummary } from "../../../hooks/api/partner-email-templates"
import { isServerNeedsUpdate } from "../../../lib/client/needs-update"

/**
 * Settings → Emails. The emails the shop sends, in two short lists, each
 * Default or Customised. A row opens the whole email (./email-edit). Works the same on a shared store
 * and on the partner's own server.
 */

const STATUS: Record<PartnerEmailSummary["status"], { label: string; color: "grey" | "green" | "orange" }> = {
  default: { label: "Default", color: "grey" },
  customised: { label: "Customised", color: "green" },
  off: { label: "Off", color: "orange" },
}

const EmailRow = ({ email }: { email: PartnerEmailSummary }) => (
  <Link
    to={encodeURIComponent(email.template_key)}
    className="hover:bg-ui-bg-base-hover flex w-full items-center justify-between gap-x-4 px-6 py-4 text-left outline-none transition-fg focus-visible:shadow-borders-focus"
    data-testid={`email-row-${email.template_key}`}
  >
    <div className="flex min-w-0 flex-col">
      <Text size="small" weight="plus" className="text-ui-fg-base">
        {email.name}
      </Text>
      <Text size="small" className="text-ui-fg-subtle truncate">
        {email.description}
      </Text>
    </div>
    <Badge size="2xsmall" color={STATUS[email.status].color}>
      {STATUS[email.status].label}
    </Badge>
  </Link>
)

const Section = ({
  title,
  hint,
  emails,
}: {
  title: string
  hint: string
  emails: PartnerEmailSummary[]
}) => (
  <Container className="divide-y p-0">
    <div className="px-6 py-4">
      <Heading level="h2">{title}</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        {hint}
      </Text>
    </div>
    {emails.map((e) => (
      <EmailRow key={e.template_key} email={e} />
    ))}
  </Container>
)

export const SettingsEmails = () => {
  const { data, isPending, isError, error } = usePartnerEmailTemplates()
  const emails = data?.email_templates ?? []

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet>
      <Container className="px-6 py-4">
        <Heading>Emails</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          The emails your shop sends. Change the wording of any of them, or keep the default.
        </Text>
      </Container>
      {isPending ? (
        <>
          <SectionSkeleton rows={6} />
          <SectionSkeleton rows={3} />
        </>
      ) : isServerNeedsUpdate(error) ? null : isError ? (
        <Container className="px-6 py-4">
          <Text size="small" className="text-ui-fg-error">
            Couldn't load your emails. Please try again.
          </Text>
        </Container>
      ) : (
        <>
          <Section
            title="To your buyers"
            hint="Order updates, receipts and links your buyers get."
            emails={emails.filter((e) => e.audience === "buyer")}
          />
          <Section
            title="To you"
            hint="Emails about your own orders."
            emails={emails.filter((e) => e.audience === "shop_owner")}
          />
        </>
      )}
    </SingleColumnPage>
  )
}
