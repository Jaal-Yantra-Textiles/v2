import * as Handlebars from "handlebars"

/**
 * The helpers every email template may use: formatDate, formatYear,
 * formatMoney, orderRef, capitalize. Registered once, on the shared Handlebars.
 * (Moved here from fetch-email-template so lib code can render without
 * importing a workflow step.)
 */
let templateHelpersRegistered = false

export const registerEmailTemplateHelpers = () => {
  if (templateHelpersRegistered) {
    return
  }

  Handlebars.registerHelper("formatDate", function (value: any, options: Handlebars.HelperOptions) {
    try {
      const locale = options?.hash?.locale || "en-US"
      const dateStyle = options?.hash?.dateStyle || "medium"
      const date = new Date(value)

      if (isNaN(date.getTime())) {
        return value ?? ""
      }

      return new Intl.DateTimeFormat(locale, { dateStyle }).format(date)
    } catch {
      return value ?? ""
    }
  })

  Handlebars.registerHelper("formatYear", function (value: any) {
    const date = new Date(value)
    if (isNaN(date.getTime())) {
      return value ?? ""
    }

    return `${date.getFullYear()}`
  })

  Handlebars.registerHelper("formatMoney", function (
    currencyCode: string,
    amount: number,
    options: Handlebars.HelperOptions
  ) {
    try {
      const locale = options?.hash?.locale || "en-US"
      const formatter = new Intl.NumberFormat(locale, {
        style: "currency",
        currency: currencyCode?.toUpperCase?.() || "USD",
      })

      return formatter.format(Number(amount) || 0)
    } catch {
      return `${amount ?? 0} ${currencyCode ?? ""}`.trim()
    }
  })

  // "#5024" from 182, "5024" or "#5024": senders pass the order number in all three shapes.
  Handlebars.registerHelper("orderRef", function (value: any) {
    const v = String(value ?? "").trim().replace(/^#+/, "")
    return v ? `#${v}` : ""
  })

  Handlebars.registerHelper("capitalize", function (value: string) {
    if (typeof value !== "string" || !value.length) {
      return value ?? ""
    }

    return value.charAt(0).toUpperCase() + value.slice(1)
  })

  templateHelpersRegistered = true
}
