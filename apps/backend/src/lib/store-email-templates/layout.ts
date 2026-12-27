/**
 * The frame every store email shares. Everything shop-specific comes from
 * `{{store.*}}` (see branding.ts), filled in when the email is sent: the
 * shop's name and logo in the header, its colour on buttons, its address and
 * contact details in the footer. Nothing here names JYT.
 */

/** A button in the shop's own colour. `href` and `label` may hold Handlebars. */
export const button = (href: string, label: string) =>
  `<p style="margin:24px 0;"><a href="${href}" style="display:inline-block;background:{{store.primary_color}};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:600;">${label}</a></p>`

/** A two-column table row: label left, value right. */
export const row = (label: string, value: string) =>
  `<tr><td style="padding:6px 0;color:#555555;">${label}</td><td style="padding:6px 0;text-align:right;">${value}</td></tr>`

/** "Hi Asha," with a fallback, from whichever name variable the sender passes. */
export const greeting = (nameVar: string) =>
  `<p style="margin:0 0 16px;">Hi {{#if ${nameVar}}}{{${nameVar}}}{{else}}there{{/if}},</p>`

export function layout(opts: { preheader: string; title: string; body: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${opts.title}</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1f1f;">
<span style="display:none;max-height:0;overflow:hidden;">${opts.preheader}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f4;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;">
<tr><td style="padding:24px 28px;border-bottom:3px solid {{store.primary_color}};">
{{#if store.logo_url}}<a href="{{store.url}}"><img src="{{store.logo_url}}" alt="{{store.name}}" style="max-height:48px;max-width:200px;border:0;"></a>{{else}}<a href="{{store.url}}" style="font-size:20px;font-weight:700;color:{{store.primary_color}};text-decoration:none;">{{store.name}}</a>{{/if}}
</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6;">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">${opts.title}</h1>
${opts.body}
</td></tr>
<tr><td style="padding:20px 28px;background:#fafaf9;font-size:13px;line-height:1.5;color:#6b6b6b;">
<p style="margin:0 0 6px;"><strong style="color:#1f1f1f;">{{store.name}}</strong>{{#if store.url}} · <a href="{{store.url}}" style="color:{{store.accent_color}};">{{store.host}}</a>{{/if}}</p>
{{#if store.support_email}}<p style="margin:0 0 6px;">Questions? Reply to this email or write to <a href="mailto:{{store.support_email}}" style="color:{{store.accent_color}};">{{store.support_email}}</a>{{#if store.support_phone}} · {{store.support_phone}}{{/if}}.</p>{{else}}{{#if store.support_phone}}<p style="margin:0 0 6px;">Questions? Call or message {{store.support_phone}}.</p>{{/if}}{{/if}}
<p style="margin:0;">© {{store.year}} {{store.name}}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}
