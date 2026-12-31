/**
 * The `order-credit-applied` email (order #5022: a buyer paid part of what she
 * owed outside the system and it was taken off her order). Same house style
 * as `order-refunded-template.ts`: dark header, textile stripes, cream body.
 *
 * The admin preview and the send render from this constant when no live
 * email-template row with this key exists yet; the seed script creates the
 * row from it.
 *
 * Variables: see `ORDER_CREDIT_APPLIED_VARIABLES` and `CreditEmailVars`.
 */

export const ORDER_CREDIT_APPLIED_FROM = "orders@jaalyantra.com"

export const ORDER_CREDIT_APPLIED_SUBJECT =
  "We've taken {{credit_amount}} off order {{order_display_id}}"

export const ORDER_CREDIT_APPLIED_VARIABLES: Record<string, string> = {
  customer_first_name: "Buyer first name (customer, else shipping address)",
  order_display_id: "Order number, already prefixed with # — do NOT add another #",
  order_email: "Buyer email",
  credit_amount: "This credit, formatted (e.g. A$30.00)",
  currency_upper: "Currency code in capitals (AUD)",
  reason: "Why the credit was applied, e.g. 'Paid A$30 directly by bank transfer'",
  note: "Optional note from us, or empty — renders the note block only when present",
  amount_still_owed: "Still owed after the credit, formatted, or empty when nothing is owed",
  balance_when: "'when your order ships' | 'when your order is ready' | 'once you approve your sample', or empty",
  partner_name: "Partner store name, or empty for Jaal Yantra",
  business_url: "https://jaalyantra.com — footer only",
  current_year: "Current year",
}

export const ORDER_CREDIT_APPLIED_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="x-ua-compatible" content="ie=edge">
  <title>Credit on order {{order_display_id}} — {{#if partner_name}}{{partner_name}}{{else}}Jaal Yantra{{/if}}</title>
</head>

<body style="margin:0;padding:0;background:#E9E2D4;font-family:Arial,Helvetica,sans-serif;color:#181818;">

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#E9E2D4;">
<tr>
<td align="center" style="padding:28px 12px;">

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:650px;background:#F8F5EE;">

<!-- TEXTILE STRIPE -->
<tr><td style="height:10px;background:#181818;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#C96B4B;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#D4A72C;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="height:5px;background:#315B61;font-size:0;line-height:0;">&nbsp;</td></tr>

<!-- HEADER -->
<tr>
<td style="padding:30px 34px 34px;background:#181818;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td align="left" valign="top">
<div style="font-size:11px;line-height:1;letter-spacing:3px;font-weight:bold;color:#E9E2D4;text-transform:uppercase;">{{#if partner_name}}{{partner_name}}{{else}}JAAL YANTRA{{/if}}</div>
<div style="font-size:9px;line-height:1.5;letter-spacing:1.5px;color:#99958C;margin-top:7px;text-transform:uppercase;">DESIGN · SOURCE · MAKE</div>
</td>
<td align="right" valign="top">
<div style="display:inline-block;padding:7px 10px;border:1px solid #77736B;font-size:9px;letter-spacing:1.5px;color:#F8F5EE;text-transform:uppercase;">ORDER {{order_display_id}}</div>
</td>
</tr>
</table>
<div style="height:42px;"></div>
<div style="font-size:38px;line-height:1.02;letter-spacing:-1.5px;font-weight:700;color:#F8F5EE;">We've taken {{credit_amount}}<br>off your order.</div>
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

<!-- INTRO -->
<tr>
<td style="padding:34px 34px 10px;">
<div style="font-size:14px;line-height:1.75;color:#56534D;">
Hi <strong style="color:#181818;">{{customer_first_name}}</strong>, we've applied a credit of <strong style="color:#181818;">{{credit_amount}} ({{currency_upper}})</strong> to order {{order_display_id}}. It comes off what you still owe.
</div>
</td>
</tr>

<!-- WHAT IT'S FOR -->
{{#if reason}}
<tr>
<td style="padding:18px 34px 6px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="width:8px;background:#D4A72C;font-size:0;">&nbsp;</td>
<td style="padding:17px 18px;background:#EDE7DA;">
<div style="font-size:9px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#8A6D1D;margin-bottom:8px;">WHAT IT'S FOR</div>
<div style="font-size:13px;line-height:1.7;color:#181818;">{{reason}}</div>
</td>
</tr>
</table>
</td>
</tr>
{{/if}}

<!-- NOTE FROM US -->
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

<!-- SUMMARY -->
<tr>
<td style="padding:18px 34px 6px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="width:8px;background:#315B61;font-size:0;">&nbsp;</td>
<td style="padding:17px 18px;background:#EDE7DA;">
<div style="font-size:9px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:#315B61;margin-bottom:10px;">WHERE YOUR ORDER STANDS</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="padding:2px 8px 4px 0;font-size:12px;line-height:1.6;color:#56534D;">Credit applied</td>
<td align="right" style="padding:2px 0 4px 8px;font-size:14px;font-weight:bold;color:#315B61;white-space:nowrap;">&minus;{{credit_amount}}</td>
</tr>
<tr>
<td style="padding:8px 8px 4px 0;border-top:1px solid #D9D3C7;font-size:12px;line-height:1.6;color:#181818;font-weight:bold;">Still to pay</td>
<td align="right" style="padding:8px 0 4px 8px;border-top:1px solid #D9D3C7;font-size:14px;font-weight:bold;color:{{#if amount_still_owed}}#C96B4B{{else}}#181818{{/if}};white-space:nowrap;">{{#if amount_still_owed}}{{amount_still_owed}}{{else}}Nothing{{/if}}</td>
</tr>
</table>
<div style="font-size:12px;line-height:1.65;color:#181818;margin-top:8px;">
{{#if amount_still_owed}}<strong>You now owe {{amount_still_owed}}</strong> on this order.{{#if balance_when}} We'll send you a payment link for it {{balance_when}}.{{/if}}{{else}}<strong>Nothing more to pay</strong> on this order.{{/if}}
</div>
</td>
</tr>
</table>
</td>
</tr>

<!-- FOOTNOTE -->
<tr>
<td style="padding:24px 34px 38px;">
<div style="font-size:12px;line-height:1.7;color:#77736B;">Order <strong style="color:#181818;">{{order_display_id}}</strong> &middot; sent to {{order_email}}</div>
<div style="height:8px;"></div>
<div style="font-size:12px;line-height:1.7;color:#77736B;">Questions about this credit? Simply reply to this email and a person will answer.</div>
</td>
</tr>

<!-- FOOTER -->
<tr>
<td style="background:#181818;padding:25px 34px 27px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td valign="top">
<div style="font-size:13px;font-weight:bold;letter-spacing:2px;color:#F8F5EE;">{{#if partner_name}}{{partner_name}}{{else}}JAAL YANTRA{{/if}}</div>
<div style="font-size:9px;letter-spacing:1px;color:#77736B;margin-top:7px;">जाल यंत्र — A network of making</div>
<div style="font-size:10px;line-height:1.6;color:#77736B;margin-top:9px;">Jaal Yantra Textiles &middot; <a href="{{#if business_url}}{{business_url}}{{else}}https://jaalyantra.com{{/if}}" style="color:#F8F5EE;text-decoration:underline;">jaalyantra.com</a></div>
</td>
<td align="right" valign="top">
<div style="font-size:9px;line-height:1.6;letter-spacing:1px;color:#77736B;text-transform:uppercase;">{{current_year}}<br>Textiles</div>
</td>
</tr>
</table>
</td>
</tr>

<!-- BOTTOM WEAVE -->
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
