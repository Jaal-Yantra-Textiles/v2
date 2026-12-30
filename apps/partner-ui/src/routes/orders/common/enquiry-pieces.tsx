import { Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import type { PartnerEnquiry } from "../../../hooks/api/partner-enquiries"

/**
 * What a buyer picked on the shop (#2984): the pieces with their extras and
 * notes, then their photos. Used on the request page and, from the quote form,
 * in the drawer beside it.
 */
export const EnquiryPieces = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const lines = enquiry.lines ?? []
  const files = enquiry.files ?? []

  return (
    <div className="divide-y">
      {lines.map((line) => (
        <div key={line.id} className="flex items-start gap-x-4 px-6 py-4">
          <div className="bg-ui-bg-component border-ui-border-base size-12 shrink-0 overflow-hidden rounded-md border">
            {line.thumbnail ? (
              <img src={line.thumbnail} alt="" loading="lazy" className="size-full object-cover" />
            ) : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-y-0.5">
            <Text size="small" weight="plus" className="break-words">
              {line.title}
            </Text>
            {line.options.length ? (
              <Text size="small" className="text-ui-fg-subtle break-words">
                {line.options.map((o) => `${o.label}: ${o.value}`).join(" · ")}
              </Text>
            ) : null}
            {line.note ? (
              <Text size="small" className="whitespace-pre-wrap break-words">
                “{line.note}”
              </Text>
            ) : null}
          </div>
          <Text size="small" className="shrink-0">
            {t("enquiries.pieces.count", "{{quantity}} pcs", { quantity: line.quantity })}
          </Text>
        </div>
      ))}
      {files.length ? (
        <div className="flex flex-col gap-y-2 px-6 py-4">
          <Text size="small" weight="plus">
            {t("enquiries.pieces.photos", "Their photos")}
          </Text>
          <div className="flex flex-wrap gap-2">
            {files.map((file) => (
              <a key={file.url} href={file.url} target="_blank" rel="noreferrer noopener" title={file.name}>
                {file.type.startsWith("image/") ? (
                  <img
                    src={file.url}
                    alt={file.name}
                    loading="lazy"
                    className="border-ui-border-base size-20 rounded-md border object-cover"
                  />
                ) : (
                  <span className="border-ui-border-base text-ui-fg-interactive txt-compact-small flex size-20 items-center justify-center overflow-hidden rounded-md border p-2 text-center">
                    PDF
                  </span>
                )}
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export const hasPieces = (enquiry: PartnerEnquiry) => !!(enquiry.lines?.length || enquiry.files?.length)
