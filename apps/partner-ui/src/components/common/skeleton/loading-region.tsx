import { clx } from "@medusajs/ui"
import { ReactNode } from "react"
import { useTranslation } from "react-i18next"

/**
 * Wraps the placeholder shapes of one page, section or modal: a screen reader
 * hears "Loading" once, and the shapes themselves stay silent.
 */
export const LoadingRegion = ({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) => {
  const { t } = useTranslation()

  return (
    <div role="status" aria-busy="true" className={clx("w-full", className)} data-testid="loading-region">
      <span className="sr-only">{t("labels.loading")}</span>
      {children}
    </div>
  )
}
