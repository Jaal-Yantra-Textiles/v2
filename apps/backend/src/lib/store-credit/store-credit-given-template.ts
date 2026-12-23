import { formatMoneyFor } from "../../workflows/email/workflows/order-confirmation-email-lib"

/**
 * The `store-credit-given` email: "you have ₹X to spend at <store>".
 *
 * Same house style as `order-credit-applied-template.ts`. The admin/partner
 * preview and the send render from this constant when no live email-template
 * row with this key exists yet; the seed script creates the row from it.
 */

export const STORE_CREDIT_GIVEN_TEMPLATE = "store-credit-given"
export const STORE_CREDIT_GIVEN_FROM = "updates@updates.jaalyantra.com"
export const STORE_CREDIT_GIVEN_SUBJECT = "You have {{credit_amount}} to spend at {{where}}"

export const STORE_CREDIT_GIVEN_VARIABLES: Record<string, string> = {
  customer_first_name: "Customer first name, or the part of the address before @",
  customer_email: "The address the credit was given to",
  credit_amount: "The credit, formatted (₹500.00)",
  currency_upper: "Currency code in capitals (INR)",
  where: "Where it can be spent: the partner store's name, or 'any JYT store'",
  where_detail: "One sentence on where it works and where it does not",
  store_url: "Link to the account page of the store the credit belongs to, or empty",
  note: "Optional note from the giver, or empty — renders the note block only when present",
  expires_on: "Expiry date in words (31 March 2027), or empty when it never expires",
  partner_name: "Partner store name for a partner credit, or empty for JYT's own",
  business_url: "https://jaalyantra.com — footer only",
  current_year: "Current year",
}

export type StoreCreditEmailVars = {
  customer_first_name: string
  customer_email: string
  credit_amount: string
  currency_upper: string
  where: string
  where_detail: string
  store_url: string
  note: string
  expires_on: string
  partner_name: string
  business_url: string
  current_year: string
}

export const NETWORK_WHERE = "any JYT store"

/** PURE — what the email says. */
export function buildStoreCreditEmailVars(input: {
  email: string
  first_name?: string | null
  amount: number
  currency_code: string
  scope: "network" | "partner"
  partner_name?: string | null
  store_url?: string | null
  note?: string | null
  expires_at?: Date | string | null
  now?: Date
}): StoreCreditEmailVars {
  const currency = String(input.currency_code || "inr").toLowerCase()
  const partnerName = input.scope === "partner" ? String(input.partner_name ?? "").trim() : ""
  const where = input.scope === "partner" ? partnerName || "our store" : NETWORK_WHERE
  const upper = currency.toUpperCase()
  const whereDetail =
    input.scope === "partner"
      ? `It works only at ${where}, on orders in ${upper}.`
      : `It works on our own store and on partner stores that accept JYT credit, on orders in ${upper}.`
  const expires = input.expires_at ? new Date(input.expires_at) : null
  return {
    customer_first_name: String(input.first_name || input.email.split("@")[0] || "there").trim(),
    customer_email: input.email,
    credit_amount: formatMoneyFor(currency)(Math.round(Number(input.amount) * 100) / 100),
    currency_upper: upper,
    where,
    where_detail: whereDetail,
    store_url: String(input.store_url ?? "").trim(),
    note: String(input.note ?? "").trim(),
    expires_on:
      expires && !Number.isNaN(expires.getTime())
        ? expires.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })
        : "",
    partner_name: partnerName,
    business_url: "https://jaalyantra.com",
    current_year: String((input.now ?? new Date()).getFullYear()),
  }
}

export const STORE_CREDIT_GIVEN_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="x-ua-compatible" content="ie=edge">
  <title>You have {{credit_amount}} to spend — {{#if partner_name}}{{partner_name}}{{else}}Jaal Yantra{{/if}}</title>
</head>

<body style="margin:0;padding:0;background:#E9E2D4;font-family:Arial,Helvetica,sans-serif;color:#181818;">

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#E9E2D4;">
<tr>
<td align="center" style="padding:28px 12px;">

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:650px;background:#F8F5EE;">

<tr><td style="height:10px;background:#181818;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#C96B4B;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#D4A72C;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#315B61;font-size:0;line-height:0;">&nbsp;</td></tr>

<tr>
<td style="padding:30px 34px 34px;background:#181818;">
<div style="font-size:11px;line-height:1;letter-spacing:3px;font-weight:bold;color:#E9E2D4;text-transform:uppercase;">{{#if partner_name}}{{partner_name}}{{else}}JAAL YANTRA{{/if}}</div>
<div style="font-size:9px;line-height:1.5;letter-spacing:1.5px;color:#99958C;margin-top:7px;text-transform:uppercase;">STORE CREDIT</div>
<div style="height:42px;"></div>
<div style="font-size:38px;line-height:1.02;letter-spacing:-1.5px;font-weight:700;color:#F8F5EE;">You have {{credit_amount}}<br>to spend.</div>
<div style="height:20px;"></div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="width:32px;height:4px;background:#C96B4B;font-size:0;">&nbsp;</td>
<td style="width:8px;font-size:0;">&nbsp;</td>
<td style="width:32px;height:4px;background:#D4A72C;font-size:0;">&nbsp;</td>
<td style="width:8px;font-size:0;">&nbsp;</td>
<td style="width:32px;height:4px;background:#315B61;font-size:0;">&nbsp;</td>
</tr>
</table>
</td>
</tr>

<tr>
<td style="padding:30px 34px 6px;">
<div style="font-size:15px;line-height:1.7;color:#181818;">Hi {{customer_first_name}},</div>
<div style="height:10px;"></div>
<div style="font-size:15px;line-height:1.7;color:#181818;">We have added <strong>{{credit_amount}}</strong> of store credit to your account, to spend at <strong>{{where}}</strong>.</div>
</td>
</tr>

{{#if note}}
<tr>
<td style="padding:18px 34px 6px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="width:8px;background:#C96B4B;font-size:0;">&nbsp;</td>
<td style="padding:17px 18px;background:#EDE7DA;">
<div style="font-size:9px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#C96B4B;margin-bottom:8px;">A NOTE FROM US</div>
<div style="font-size:13px;line-height:1.7;color:#181818;">{{note}}</div>
</td>
</tr>
</table>
</td>
</tr>
{{/if}}

<tr>
<td style="padding:18px 34px 6px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="width:8px;background:#315B61;font-size:0;">&nbsp;</td>
<td style="padding:17px 18px;background:#EDE7DA;">
<div style="font-size:9px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#315B61;margin-bottom:10px;">HOW TO USE IT</div>
<div style="font-size:13px;line-height:1.75;color:#181818;">
1. Sign in with this email address ({{customer_email}}). We send you a code; there is no password.<br>
2. At checkout, choose to use your store credit.<br>
3. {{where_detail}}{{#if expires_on}}<br>4. Use it by <strong>{{expires_on}}</strong>.{{/if}}
</div>
</td>
</tr>
</table>
</td>
</tr>

{{#if store_url}}
<tr>
<td style="padding:22px 34px 6px;">
<a href="{{store_url}}" style="display:inline-block;padding:14px 22px;background:#181818;color:#F8F5EE;font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;text-decoration:none;">See your credit</a>
</td>
</tr>
{{/if}}

<tr>
<td style="padding:24px 34px 38px;">
<div style="font-size:12px;line-height:1.7;color:#77736B;">Sent to {{customer_email}}. Questions about this credit? Simply reply to this email and a person will answer.</div>
</td>
</tr>

<tr>
<td style="background:#181818;padding:25px 34px 27px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td valign="top">
<div style="font-size:13px;font-weight:bold;letter-spacing:2px;color:#F8F5EE;">{{#if partner_name}}{{partner_name}}{{else}}JAAL YANTRA{{/if}}</div>
<div style="font-size:10px;line-height:1.6;color:#77736B;margin-top:9px;">Jaal Yantra Textiles &middot; <a href="{{#if business_url}}{{business_url}}{{else}}https://jaalyantra.com{{/if}}" style="color:#F8F5EE;text-decoration:underline;">jaalyantra.com</a></div>
</td>
<td align="right" valign="top">
<div style="font-size:9px;line-height:1.6;letter-spacing:1px;color:#77736B;text-transform:uppercase;">{{current_year}}<br>Textiles</div>
</td>
</tr>
</table>
</td>
</tr>

<tr><td style="height:5px;background:#315B61;font-size:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#D4A72C;font-size:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#C96B4B;font-size:0;">&nbsp;</td></tr>

</table>

</td>
</tr>
</table>

</body>
</html>
`
