import { ArrowUpRightOnBox, DocumentText } from "@medusajs/icons"
import {
  Badge,
  Button,
  Checkbox,
  Container,
  createDataTableColumnHelper,
  Heading,
  Label,
  Text,
  toast,
} from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { DataTable } from "../../../components/data-table"
import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useAcceptPartnerSupplyTerms,
  useAcceptPartnerTerms,
  usePartnerSupplyTerms,
  usePartnerTerms,
  type PartnerTermsStatus,
} from "../../../hooks/api/partner-terms"
import { SELLER_TERMS_VERSION, SellerTermsSummary } from "../../register/seller-terms-summary"
import { SUPPLY_TERMS_VERSION, SupplyTermsSummary } from "../../register/supply-terms-summary"

/**
 * #2732 — Settings → Terms: the terms this partner works under, the same
 * summaries the sign-up and re-accept screens show, whether and when they
 * accepted, and an Accept button where one is owed. The terms email links
 * here (partner.jaalyantra.com/settings/terms).
 *
 * #2945 — the documents are listed in a data table (one row per document:
 * version, status, accepted on, and actions to read or accept). The chosen
 * document's summary and Accept box show under the table; the first document
 * still to accept is chosen on load, so the email link lands on it.
 */

const acceptedOn = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : null

type DocProps = {
  testId: string
  title: string
  intro: string
  linkLabel: string
  status: PartnerTermsStatus
  summaryVersion: string
  summary: JSX.Element
  accepting: boolean
  onAccept: (version: string) => Promise<unknown>
}

export const TermsDoc = ({ testId, title, intro, linkLabel, status, summaryVersion, summary, accepting, onAccept }: DocProps) => {
  const { t } = useTranslation()
  const [ticked, setTicked] = useState(false)
  const stale = status.current_version !== summaryVersion
  const on = acceptedOn(status.accepted_at)

  const accept = async () => {
    try {
      await onAccept(status.current_version)
      toast.success(t("partner.terms.toast.accepted", "Thank you. The terms are accepted."))
    } catch (e: any) {
      toast.error(e?.message || t("partner.terms.toast.failed", "Could not save. Please try again."))
    }
  }

  return (
    <Container className="divide-y p-0" data-testid={testId}>
      <div className="flex items-center justify-between gap-x-3 px-6 py-4">
        <div>
          <Heading level="h2">{title}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {intro}
          </Text>
        </div>
        <TermsStatusBadge status={status} />
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {stale ? (
          <Text size="small" className="text-ui-fg-error">
            {t("partner.terms.stale", "A newer version of these terms is out. Reload the page to read it.")}
          </Text>
        ) : (
          summary
        )}
        {!status.needs_acceptance && (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.terms.acceptedVersion", "You accepted version {{version}}", {
              version: status.accepted_version,
            })}
            {on ? ` ${t("partner.terms.acceptedOnDate", "on {{date}}", { date: on })}` : ""}.
          </Text>
        )}
        {status.needs_acceptance && !stale && (
          <>
            <div className="flex items-start gap-x-2">
              <Checkbox id={`${testId}-tick`} checked={ticked} onCheckedChange={(v) => setTicked(v === true)} />
              <Label htmlFor={`${testId}-tick`} size="small" className="text-ui-fg-subtle cursor-pointer">
                {t("partner.terms.tickLabel", "I have read and accept the")}{" "}
                <a href={status.url} target="_blank" rel="noopener noreferrer" className="text-ui-fg-interactive underline">
                  {linkLabel}
                </a>
                .
              </Label>
            </div>
            <div>
              <Button size="small" disabled={!ticked} isLoading={accepting} onClick={accept}>
                {t("partner.terms.actions.accept", "Accept")}
              </Button>
            </div>
          </>
        )}
      </div>
    </Container>
  )
}

/** Accepted / To accept / New version to accept (they accepted an older one). */
const TermsStatusBadge = ({ status }: { status: PartnerTermsStatus }) => {
  const { t } = useTranslation()
  if (!status.needs_acceptance) {
    return (
      <Badge color="green" size="2xsmall">
        {t("partner.terms.status.accepted", "Accepted")}
      </Badge>
    )
  }
  return (
    <Badge color="orange" size="2xsmall">
      {status.accepted_version
        ? t("partner.terms.status.newVersion", "New version to accept")
        : t("partner.terms.status.toAccept", "To accept")}
    </Badge>
  )
}

type TermsRow = DocProps & { id: "seller" | "supply" }

const columnHelper = createDataTableColumnHelper<TermsRow>()

const useColumns = (onOpen: (id: TermsRow["id"]) => void) => {
  const { t } = useTranslation()

  return useMemo(
    () => [
      columnHelper.accessor("title", {
        header: t("partner.terms.columns.document", "Document"),
        cell: ({ row }) => (
          <div className="flex flex-col py-2">
            <Text size="small" weight="plus" className="text-ui-fg-base">
              {row.original.title}
            </Text>
            <Text size="small" className="text-ui-fg-subtle whitespace-normal">
              {row.original.intro}
            </Text>
          </div>
        ),
      }),
      columnHelper.display({
        id: "version",
        header: t("partner.terms.columns.version", "Version"),
        cell: ({ row }) => row.original.status.current_version,
      }),
      columnHelper.display({
        id: "status",
        header: t("partner.terms.columns.status", "Status"),
        cell: ({ row }) => <TermsStatusBadge status={row.original.status} />,
      }),
      columnHelper.display({
        id: "accepted_on",
        header: t("partner.terms.columns.acceptedOn", "Accepted on"),
        cell: ({ row }) => {
          const { accepted_at, accepted_version, current_version } = row.original.status
          const on = acceptedOn(accepted_at)
          if (!on && !accepted_version) return "-"
          // Name the version when it is not the current one, so an older
          // acceptance doesn't read as acceptance of the new terms.
          const older = accepted_version && accepted_version !== current_version
          return (
            <span>
              {on ?? "-"}
              {older ? (
                <span className="text-ui-fg-subtle">
                  {" "}
                  ({t("partner.terms.versionShort", "version {{version}}", { version: accepted_version })})
                </span>
              ) : null}
            </span>
          )
        },
      }),
      columnHelper.action({
        actions: (ctx) => {
          const row = ctx.row.original
          return [
            [
              {
                icon: <DocumentText />,
                label: row.status.needs_acceptance
                  ? t("partner.terms.actions.readAndAccept", "Read and accept")
                  : t("partner.terms.actions.readSummary", "Read summary"),
                onClick: () => onOpen(row.id),
              },
              {
                icon: <ArrowUpRightOnBox />,
                label: t("partner.terms.actions.openFull", "Open full terms"),
                onClick: () => {
                  window.open(row.status.url, "_blank", "noopener,noreferrer")
                },
              },
            ],
          ]
        },
      }),
    ],
    [onOpen, t]
  )
}

export const SettingsTerms = () => {
  const { t } = useTranslation()
  const { data: seller, isPending: sellerLoading } = usePartnerTerms()
  const { data: supply } = usePartnerSupplyTerms()
  const acceptSeller = useAcceptPartnerTerms()
  const acceptSupply = useAcceptPartnerSupplyTerms()
  // Supply terms are shown to partners JYT sends work to, and to anyone who
  // has already accepted them.
  const showSupply = !!supply && (supply.applies || !!supply.accepted_version)

  const rows: TermsRow[] = []
  if (seller) {
    rows.push({
      id: "seller",
      testId: "terms-seller",
      title: t("partner.terms.seller.title", "Seller and maker terms"),
      intro: t("partner.terms.seller.intro", "Selling through JYT: payments, charges, returns and verification."),
      linkLabel: t("partner.terms.seller.linkLabel", "seller and maker terms"),
      status: seller,
      summaryVersion: SELLER_TERMS_VERSION,
      summary: <SellerTermsSummary />,
      accepting: acceptSeller.isPending,
      onAccept: (v) => acceptSeller.mutateAsync(v),
    })
  }
  if (showSupply && supply) {
    rows.push({
      id: "supply",
      testId: "terms-supply",
      title: t("partner.terms.supply.title", "Making and supplying for JYT"),
      intro: t(
        "partner.terms.supply.intro",
        "Work JYT sends you: quality checks, when you are paid, our designs and materials."
      ),
      linkLabel: t("partner.terms.supply.linkLabel", "terms for making and supplying for JYT"),
      status: supply,
      summaryVersion: SUPPLY_TERMS_VERSION,
      summary: <SupplyTermsSummary />,
      accepting: acceptSupply.isPending,
      onAccept: (v) => acceptSupply.mutateAsync(v),
    })
  }

  // The document whose summary shows under the table. Until the partner picks
  // one, it is the first still to accept (else the first row).
  const [picked, setPicked] = useState<TermsRow["id"] | null>(null)
  const open =
    rows.find((r) => r.id === picked) ?? rows.find((r) => r.status.needs_acceptance) ?? rows[0]

  const columns = useColumns(setPicked)

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0">
        <DataTable
          data={rows}
          columns={columns}
          rowCount={rows.length}
          getRowId={(row) => row.id}
          enablePagination={false}
          enableSearch={false}
          heading={t("partner.terms.heading", "Terms")}
          subHeading={t(
            "partner.terms.subHeading",
            "The terms you work with JYT under. The full text of each is on our website."
          )}
          isLoading={sellerLoading}
          emptyState={{
            empty: {
              heading: t("partner.terms.empty.heading", "No terms to show"),
              description: t("partner.terms.empty.description", "Your terms will show here."),
            },
          }}
        />
      </Container>
      {open && (
        <TermsDoc
          key={open.id}
          testId={open.testId}
          title={open.title}
          intro={open.intro}
          linkLabel={open.linkLabel}
          status={open.status}
          summaryVersion={open.summaryVersion}
          summary={open.summary}
          accepting={open.accepting}
          onAccept={open.onAccept}
        />
      )}
    </SingleColumnPage>
  )
}
