import { button, greeting, layout, row } from "./layout"

/**
 * A dedicated store's own emails: to its buyers, and to the shop owner about
 * their orders. Written for a shop, not copied from JYT's set.
 *
 * Each template reads the variables its sender already passes (named in the
 * comment above it) plus `{{store.*}}`, which the send path adds on a store
 * instance. `{{orderRef x}}` prints "#5024" whether the sender passes 5024 or
 * "#5024" (they differ).
 *
 * `from` is empty on purpose: an empty template sender makes the email
 * provider use the instance's own address (RESEND_FROM_EMAIL /
 * MAILJET_FROM_EMAIL), so a store never sends from JYT's domain.
 */
export type StoreEmailTemplate = {
  template_key: string
  name: string
  description: string
  subject: string
  html_content: string
  template_type: string
  /** Who receives it. */
  audience: "buyer" | "shop_owner"
}

const itemsTable = (each: string, title: string, qty: string, extra = "") =>
  `{{#if ${each}.length}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-top:1px solid #eeeeee;">
{{#each ${each}}}<tr><td style="padding:8px 0;border-bottom:1px solid #eeeeee;">{{${title}}}${extra}</td><td style="padding:8px 0;border-bottom:1px solid #eeeeee;text-align:right;white-space:nowrap;">× {{${qty}}}</td></tr>{{/each}}
</table>{{/if}}`

const shipAddress = (a: string) =>
  `{{#if ${a}.address_1}}<p style="margin:16px 0 0;color:#555555;font-size:14px;"><strong style="color:#1f1f1f;">Delivering to</strong><br>{{${a}.first_name}} {{${a}.last_name}}<br>{{${a}.address_1}}{{#if ${a}.address_2}}, {{${a}.address_2}}{{/if}}<br>{{${a}.city}} {{${a}.postal_code}}</p>{{/if}}`

export const STORE_EMAIL_TEMPLATES: StoreEmailTemplate[] = [
  // ── Orders ────────────────────────────────────────────────────────────
  {
    // sender: subscribers/order-placed.ts → orderEmailBasics() + store_url
    template_key: "order-placed",
    name: "Order confirmation",
    description: "To the buyer when an order is placed.",
    template_type: "order",
    audience: "buyer",
    subject: "Thank you for your order {{orderRef order_display_id}} · {{store.name}}",
    html_content: layout({
      preheader: "We have your order {{orderRef order_display_id}}.",
      title: "Thank you for your order",
      body: `${greeting("customer_first_name")}
<p>We have your order <strong>{{orderRef order_display_id}}</strong> and will let you know as soon as it ships.</p>
{{#if items.length}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-top:1px solid #eeeeee;">
{{#each items}}<tr><td style="padding:10px 0;border-bottom:1px solid #eeeeee;">{{#if thumbnail}}<img src="{{thumbnail}}" alt="" width="48" style="border-radius:4px;vertical-align:middle;margin-right:10px;">{{/if}}{{title}}{{#if variant}} <span style="color:#6b6b6b;">· {{variant}}</span>{{/if}} × {{quantity}}</td><td style="padding:10px 0;border-bottom:1px solid #eeeeee;text-align:right;white-space:nowrap;">{{line_total}}</td></tr>{{/each}}
</table>{{/if}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
{{#if subtotal}}${row("Items", "{{subtotal}}")}{{/if}}
{{#if shipping_total}}${row("Delivery", "{{shipping_total}}")}{{/if}}
{{#if discount_total}}${row("Discount", "−{{discount_total}}")}{{/if}}
{{#if tax_total}}${row("Tax", "{{tax_total}}")}{{/if}}
${row("<strong>Total</strong>", "<strong>{{order_total}}</strong>")}
{{#if payment.paid}}${row("Paid{{#if payment.method}} by {{payment.method}}{{/if}}", "{{payment.paid}}")}{{/if}}
{{#if payment.balance_due}}${row("Still to pay", "{{payment.balance_due}}")}{{/if}}
</table>
{{#if delivery.pickup}}<p style="margin:16px 0 0;"><strong>Collect from</strong><br>{{delivery.pickup.name}}{{#if delivery.pickup.place}}, {{delivery.pickup.place}}{{/if}}</p>{{else}}{{#if delivery.address_lines.length}}<p style="margin:16px 0 0;color:#555555;font-size:14px;"><strong style="color:#1f1f1f;">Delivering to</strong><br>{{#each delivery.address_lines}}{{this}}<br>{{/each}}</p>{{/if}}{{/if}}
{{#if delivery.made_to_order}}<p style="color:#555555;">Your pieces are made to order. We will write when they are ready to ship.</p>{{/if}}
{{#if store.url}}${button("{{store.url}}", "Visit {{store.name}}")}{{/if}}`,
    }),
  },
  {
    // sender: subscribers/order-canceled.ts → orderEmailBasics() + refund_amount
    template_key: "order-canceled",
    name: "Order cancelled",
    description: "To the buyer when an order is cancelled.",
    template_type: "order",
    audience: "buyer",
    subject: "Your order {{orderRef order_display_id}} has been cancelled",
    html_content: layout({
      preheader: "Order {{orderRef order_display_id}} is cancelled.",
      title: "Your order has been cancelled",
      body: `${greeting("customer_first_name")}
<p>Your order <strong>{{orderRef order_display_id}}</strong> has been cancelled.</p>
{{#if refund_amount}}<p>We will refund <strong>{{refund_amount}}</strong> to your original payment method. Banks usually take 5–7 working days to show it.</p>{{/if}}
<p>If you did not expect this, just reply and we will sort it out.</p>`,
    }),
  },
  {
    // sender: subscribers/order-edit-confirmed.ts → customer_first_name, order_display_id, difference_due, order_total
    template_key: "order-edit-confirmed",
    name: "Order changed",
    description: "To the buyer when a change to their order is confirmed.",
    template_type: "order",
    audience: "buyer",
    subject: "Your order {{orderRef order_display_id}} has been updated",
    html_content: layout({
      preheader: "We made the change to order {{orderRef order_display_id}}.",
      title: "Your order has been updated",
      body: `${greeting("customer_first_name")}
<p>We have made the change to your order <strong>{{orderRef order_display_id}}</strong>.{{#if order_total}} The new total is <strong>{{order_total}}</strong>.{{/if}}</p>
{{#if difference_due}}<p>There is <strong>{{difference_due}}</strong> left to pay. We will send you a link to pay it.</p>{{/if}}`,
    }),
  },
  {
    // sender: subscribers/order-fullfilled.ts → order_id (display id), items[], shipping_address
    template_key: "order-fulfillment-procured",
    name: "Order packed",
    description: "To the buyer when their order is packed and getting ready to ship.",
    template_type: "order",
    audience: "buyer",
    subject: "Your order {{orderRef order_id}} is packed",
    html_content: layout({
      preheader: "Order {{orderRef order_id}} is packed and getting ready to ship.",
      title: "Your order is packed",
      body: `${greeting("shipping_address.first_name")}
<p>Your order <strong>{{orderRef order_id}}</strong> is packed and getting ready to ship. We will send the tracking details as soon as it leaves us.</p>
${itemsTable("items", "title", "quantity")}
${shipAddress("shipping_address")}`,
    }),
  },
  {
    // sender: workflows/orders/cancel-shipment.ts → customer_name, order_display_id
    template_key: "order-courier-changed",
    name: "Courier changed",
    description: "To the buyer when their parcel moves to a different courier.",
    template_type: "shipping",
    audience: "buyer",
    subject: "An update on your order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "Your parcel is going with a different courier.",
      title: "A quick update on your delivery",
      body: `${greeting("customer_name")}
<p>Your order <strong>{{orderRef order_display_id}}</strong> is going with a different courier. Any tracking link we sent before no longer works. We will send the new one as soon as the parcel is booked.</p>`,
    }),
  },

  {
    // sender: subscribers/jyt-production-buyer-email.ts (#3062 slice 4) → order_id (display id), customer_name, items[]
    template_key: "order-in-production",
    name: "Order in production",
    description: "To the buyer when the maker starts making their pieces.",
    template_type: "order",
    audience: "buyer",
    subject: "Your order {{orderRef order_id}} is being made",
    html_content: layout({
      preheader: "The maker has started on order {{orderRef order_id}}.",
      title: "Your order is being made",
      body: `${greeting("customer_name")}
<p>The maker has started on your order <strong>{{orderRef order_id}}</strong>. We will write again when it ships.</p>
${itemsTable("items", "title", "quantity")}`,
    }),
  },

  // ── Shipping ──────────────────────────────────────────────────────────
  {
    // sender: workflows/email/workflows/send-shipment-status-email.ts (shipped)
    template_key: "order-shipment-created",
    name: "Order shipped",
    description: "To the buyer when the parcel ships, with tracking.",
    template_type: "shipping",
    audience: "buyer",
    subject: "Your order {{orderRef order_id}} is on its way",
    html_content: layout({
      preheader: "Order {{orderRef order_id}} has shipped.",
      title: "Your order is on its way",
      body: `${greeting("customer_name")}
<p>Good news: your order <strong>{{orderRef order_id}}</strong> has shipped.</p>
{{#if tracking_links.length}}{{#each tracking_links}}${button("{{url}}", "Track {{label}}")}{{/each}}{{else}}{{#if tracking_numbers.length}}<p>Tracking number: {{#each tracking_numbers}}<strong>{{this}}</strong> {{/each}}</p>{{/if}}{{/if}}
${itemsTable("items", "title", "quantity")}
${shipAddress("shipping_address")}`,
    }),
  },
  {
    // sender: send-shipment-status-email.ts (delivered)
    template_key: "order-shipment-delivered",
    name: "Order delivered",
    description: "To the buyer when the courier marks the parcel delivered.",
    template_type: "shipping",
    audience: "buyer",
    subject: "Delivered: your order {{orderRef order_id}}",
    html_content: layout({
      preheader: "Order {{orderRef order_id}} was delivered.",
      title: "Your order was delivered",
      body: `${greeting("customer_name")}
<p>Your order <strong>{{orderRef order_id}}</strong> was delivered{{#if delivered_at}} on {{formatDate delivered_at}}{{/if}}. We hope you love it.</p>
<p>If anything is missing or not right, reply to this email and we will help.</p>
${itemsTable("items", "title", "quantity")}`,
    }),
  },
  {
    // sender: send-shipment-status-email.ts (delivered + in-person pickup) → pickup {name, place}
    template_key: "order-pickup-handed-over",
    name: "Order collected",
    description: "To the buyer when they collect their order in person.",
    template_type: "shipping",
    audience: "buyer",
    subject: "You have collected order {{orderRef order_id}}",
    html_content: layout({
      preheader: "Order {{orderRef order_id}} was handed over.",
      title: "Thanks for collecting your order",
      body: `${greeting("customer_name")}
<p>Your order <strong>{{orderRef order_id}}</strong> was handed to you{{#if pickup.name}} at {{pickup.name}}{{/if}}{{#if pickup.place}}, {{pickup.place}}{{/if}}. Thank you for shopping with us.</p>
${itemsTable("items", "title", "quantity")}`,
    }),
  },

  // ── Money ─────────────────────────────────────────────────────────────
  {
    // sender: lib/payments/order-refund-email.ts → refund vars
    template_key: "order-refunded",
    name: "Refund sent",
    description: "To the buyer when money is refunded.",
    template_type: "payment",
    audience: "buyer",
    subject: "We have refunded {{refund_amount}} for order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "A refund of {{refund_amount}} is on its way.",
      title: "Your refund is on its way",
      body: `${greeting("customer_first_name")}
<p>We have refunded <strong>{{refund_amount}}</strong> for your order <strong>{{orderRef order_display_id}}</strong>{{#if payment_method}} to your {{payment_method}}{{/if}}. Banks usually take 5–7 working days to show it.</p>
{{#if note}}<p>{{note}}</p>{{/if}}
{{#if bitcoin_claim_link}}${button("{{bitcoin_claim_link}}", "Claim your refund")}{{/if}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
{{#if paid_total}}${row("Paid", "{{paid_total}}")}{{/if}}
{{#if refunded_total}}${row("Refunded in total", "{{refunded_total}}")}{{/if}}
{{#if net_paid}}${row("Net paid", "{{net_paid}}")}{{/if}}
</table>
{{#if balance_due}}<p>{{balance_due}} is still to pay{{#if balance_when}} {{balance_when}}{{/if}}.</p>{{#if balance_link}}${button("{{balance_link}}", "Pay {{balance_due}}")}{{/if}}{{/if}}`,
    }),
  },
  {
    // sender: lib/payments/apply-order-credit.ts → credit vars
    template_key: "order-credit-applied",
    name: "Payment recorded",
    description: "To the buyer when a payment or credit is recorded against their order.",
    template_type: "payment",
    audience: "buyer",
    subject: "{{credit_amount}} recorded on order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "We recorded {{credit_amount}} on your order.",
      title: "We recorded {{credit_amount}} on your order",
      body: `${greeting("customer_first_name")}
<p>We have recorded <strong>{{credit_amount}} {{currency_upper}}</strong> on your order <strong>{{orderRef order_display_id}}</strong>{{#if reason}}: {{reason}}{{/if}}.</p>
{{#if note}}<p>{{note}}</p>{{/if}}
{{#if paid_in_full}}<p>Your order is now paid in full. Thank you.</p>{{else}}{{#if amount_still_owed}}<p>{{amount_still_owed}} is still to pay{{#if balance_when}} {{balance_when}}{{/if}}.</p>{{/if}}{{/if}}`,
    }),
  },
  {
    // sender: lib/payments/order-payment-link.ts → customer_first_name, order_display_id, amount_due, pay_url, items
    template_key: "order-payment-link",
    name: "Payment link",
    description: "To the buyer with a link to pay what is owed on an order.",
    template_type: "payment",
    audience: "buyer",
    subject: "Pay {{amount_due}} for order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "Your link to pay {{amount_due}}.",
      title: "Your payment link",
      body: `${greeting("customer_first_name")}
<p><strong>{{amount_due}}</strong> is due on your order <strong>{{orderRef order_display_id}}</strong>. You can pay it securely here:</p>
{{#if pay_url}}${button("{{pay_url}}", "Pay {{amount_due}}")}{{/if}}
${itemsTable("items", "title", "quantity")}`,
    }),
  },
  {
    // sender: lib/payments/send-order-invoice.ts → buildOrderInvoiceVars()
    template_key: "order-invoice",
    name: "Invoice",
    description: "To the buyer: the bill for their order, with a link to pay any balance.",
    template_type: "payment",
    audience: "buyer",
    subject: "Invoice for order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "The bill for order {{orderRef order_display_id}}.",
      title: "Your invoice",
      body: `${greeting("customer_first_name")}
<p>Here is the bill for your order <strong>{{orderRef order_display_id}}</strong>.</p>
{{#if lines.length}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-top:1px solid #eeeeee;">
{{#each lines}}<tr><td style="padding:8px 0;border-bottom:1px solid #eeeeee;">{{title}}{{#if variant}} <span style="color:#6b6b6b;">· {{variant}}</span>{{/if}} × {{quantity}}{{#if note}}<br><span style="color:#6b6b6b;font-size:13px;">{{note}}</span>{{/if}}</td><td style="padding:8px 0;border-bottom:1px solid #eeeeee;text-align:right;white-space:nowrap;">{{line_total}}</td></tr>{{/each}}
</table>{{/if}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
{{#if subtotal}}${row("Items", "{{subtotal}}")}{{/if}}
{{#if shipping}}${row("Delivery", "{{shipping}}")}{{/if}}
{{#if credits}}${row("Credits", "−{{credits}}")}{{/if}}
${row("<strong>Total</strong>", "<strong>{{order_total}}</strong>")}
{{#if paid}}${row("Paid", "{{paid}}")}{{/if}}
{{#if balance_due}}${row("<strong>To pay</strong>", "<strong>{{balance_due}}</strong>")}{{/if}}
</table>
{{#if pay_url}}${button("{{pay_url}}", "Pay {{balance_due}}")}{{else}}{{#unless balance_due}}<p>Paid in full. Thank you.</p>{{/unless}}{{/if}}`,
    }),
  },
  {
    // sender: lib/invoices/send-tax-invoice-email.ts → TaxInvoiceEmailVars (PDF attached)
    template_key: "order-tax-invoice",
    name: "Tax invoice",
    description: "To the buyer with the tax invoice PDF attached.",
    template_type: "payment",
    audience: "buyer",
    subject: "Tax invoice {{invoice_number}} for order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "Tax invoice {{invoice_number}} is attached.",
      title: "Your tax invoice",
      body: `${greeting("customer_first_name")}
<p>Your tax invoice <strong>{{invoice_number}}</strong>{{#if invoice_date}} dated {{invoice_date}}{{/if}} for order <strong>{{orderRef order_display_id}}</strong> is attached.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
{{#if taxable}}${row("Taxable value", "{{taxable}}")}{{/if}}
{{#if tax}}${row("Tax", "{{tax}}")}{{/if}}
${row("<strong>Invoice total</strong>", "<strong>{{grand_total}}</strong>")}
{{#if paid}}${row("Paid", "{{paid}}")}{{/if}}
{{#if balance_due}}${row("To pay", "{{balance_due}}")}{{/if}}
</table>`,
    }),
  },
  {
    // sender: lib/store-credit/grants.ts → store-credit-given vars
    template_key: "store-credit-given",
    name: "Store credit",
    description: "To the buyer when they are given store credit.",
    template_type: "payment",
    audience: "buyer",
    subject: "You have {{credit_amount}} of credit at {{store.name}}",
    html_content: layout({
      preheader: "{{credit_amount}} of credit, ready for your next order.",
      title: "You have {{credit_amount}} to spend",
      body: `${greeting("customer_first_name")}
<p>We have added <strong>{{credit_amount}} {{currency_upper}}</strong> of store credit to your account{{#if customer_email}} ({{customer_email}}){{/if}}. It comes off your next order automatically when you sign in with this email.</p>
{{#if where_detail}}<p>{{where_detail}}</p>{{/if}}
{{#if note}}<p>{{note}}</p>{{/if}}
{{#if expires_on}}<p>Use it by <strong>{{expires_on}}</strong>.</p>{{/if}}
${button("{{#if store_url}}{{store_url}}{{else}}{{store.url}}{{/if}}", "Shop now")}`,
    }),
  },
  {
    // sender: lib/order-approval/order-approval.ts → item_title, order_display_id, customer_name, note, approval_url, ttl_days
    template_key: "order-approval-request",
    name: "Approval needed",
    description: "To the buyer when a piece is ready for their approval before it is finished or sent.",
    template_type: "order",
    audience: "buyer",
    subject: "{{#if item_title}}Your {{item_title}} is ready for your approval{{else}}Order {{orderRef order_display_id}} is ready for your approval{{/if}}",
    html_content: layout({
      preheader: "Have a look and tell us if it is right.",
      title: "Ready for your approval",
      body: `${greeting("customer_name")}
<p>{{#if item_title}}Your <strong>{{item_title}}</strong> from order <strong>{{orderRef order_display_id}}</strong>{{else}}Your order <strong>{{orderRef order_display_id}}</strong>{{/if}} is ready for you to look at. Please approve it or tell us what to change.</p>
{{#if note}}<p>{{note}}</p>{{/if}}
${button("{{approval_url}}", "Review and approve")}
{{#if ttl_days}}<p style="color:#6b6b6b;font-size:13px;">This link works for {{ttl_days}} days. No sign-in needed.</p>{{/if}}`,
    }),
  },
  {
    // sender: lib/order-approval/order-approval.ts → order_display_id, customer_name, balance_amount, pay_url
    template_key: "order-approval-balance-due",
    name: "Balance due after approval",
    description: "To the buyer after they approve, when a balance is left to pay.",
    template_type: "payment",
    audience: "buyer",
    subject: "Balance due for order {{orderRef order_display_id}}",
    html_content: layout({
      preheader: "Thanks for approving. {{balance_amount}} is left to pay.",
      title: "Thanks for approving",
      body: `${greeting("customer_name")}
<p>Thank you for approving order <strong>{{orderRef order_display_id}}</strong>. <strong>{{balance_amount}}</strong> is left to pay before we send it.</p>
{{#if pay_url}}${button("{{pay_url}}", "Pay {{balance_amount}}")}{{/if}}`,
    }),
  },

  // ── After delivery ────────────────────────────────────────────────────
  {
    // sender: subscribers/order-delivered-feedback.ts → customer_name, order_display, feedback_url
    template_key: "order-feedback-request",
    name: "How was your order?",
    description: "To the buyer after delivery, asking for a rating.",
    template_type: "feedback",
    audience: "buyer",
    subject: "How was your order {{order_display}}?",
    html_content: layout({
      preheader: "Tell us what you think. It takes a minute.",
      title: "How was your order?",
      body: `${greeting("customer_name")}
<p>Your order <strong>{{order_display}}</strong> arrived recently. We would love to know what you think. It takes a minute.</p>
${button("{{feedback_url}}", "Rate your order")}`,
    }),
  },
  {
    // sender: jobs/send-feedback-reminders.ts → customer_name, order_display, feedback_url
    template_key: "feedback-reminder",
    name: "Feedback reminder",
    description: "A single reminder to the buyer who has not rated their order yet.",
    template_type: "feedback",
    audience: "buyer",
    subject: "A quick reminder: how was order {{order_display}}?",
    html_content: layout({
      preheader: "One minute to tell us how it went.",
      title: "Still have a minute?",
      body: `${greeting("customer_name")}
<p>We would still love to hear how your order <strong>{{order_display}}</strong> went. This is the only reminder we will send.</p>
${button("{{feedback_url}}", "Rate your order")}`,
    }),
  },

  // ── Account ───────────────────────────────────────────────────────────
  {
    // sender: subscribers/password-reset.ts → reset_url
    template_key: "password-reset",
    name: "Reset your password",
    description: "To anyone who asks to reset their password.",
    template_type: "account",
    audience: "buyer",
    subject: "Reset your {{store.name}} password",
    html_content: layout({
      preheader: "Your link to set a new password.",
      title: "Reset your password",
      body: `<p>Someone asked to reset the password for your {{store.name}} account. If it was you, set a new one here:</p>
${button("{{reset_url}}", "Set a new password")}
<p style="color:#6b6b6b;font-size:13px;">If you did not ask for this, ignore this email. Your password stays the same.</p>`,
    }),
  },
  {
    // sender: subscribers/customer-email-otp-requested.ts → code, expires_label
    template_key: "customer-login-code",
    name: "Sign-in code",
    description: "To the buyer: a one-time code to sign in.",
    template_type: "account",
    audience: "buyer",
    subject: "{{code}} is your {{store.name}} sign-in code",
    html_content: layout({
      preheader: "Your sign-in code.",
      title: "Your sign-in code",
      body: `<p>Enter this code to sign in to {{store.name}}:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:16px 0;">{{code}}</p>
{{#if expires_label}}<p style="color:#6b6b6b;font-size:13px;">It works for {{expires_label}}. If you did not ask for it, ignore this email.</p>{{/if}}`,
    }),
  },

  // ── To the shop owner ─────────────────────────────────────────────────
  {
    // sender: workflows/email/workflows/send-partner-order-email.ts (placed)
    template_key: "partner-order-placed",
    name: "New order (shop owner)",
    description: "To the shop's admins when a new order comes in.",
    template_type: "order",
    audience: "shop_owner",
    subject: "New order {{orderRef order_display_id}} · {{order_total}}",
    html_content: layout({
      preheader: "{{customer_name}} placed order {{orderRef order_display_id}}.",
      title: "New order {{orderRef order_display_id}}",
      body: `<p><strong>{{customer_name}}</strong>{{#if customer_email}} ({{customer_email}}){{/if}} placed an order for <strong>{{order_total}}</strong>{{#if payment_status}} · payment {{payment_status}}{{/if}}.</p>
{{#if items.length}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-top:1px solid #eeeeee;">
{{#each items}}<tr><td style="padding:8px 0;border-bottom:1px solid #eeeeee;">{{title}}{{#if variant_title}} <span style="color:#6b6b6b;">· {{variant_title}}</span>{{/if}} × {{quantity}}</td><td style="padding:8px 0;border-bottom:1px solid #eeeeee;text-align:right;">{{price}}</td></tr>{{/each}}
</table>{{/if}}
{{#if order_url}}${button("{{order_url}}", "Open the order")}{{/if}}`,
    }),
  },
  {
    // sender: send-partner-order-email.ts (fulfilled)
    template_key: "partner-order-fulfilled",
    name: "Order fulfilled (shop owner)",
    description: "To the shop's admins when an order is fulfilled.",
    template_type: "order",
    audience: "shop_owner",
    subject: "Order {{orderRef order_display_id}} is fulfilled",
    html_content: layout({
      preheader: "Order {{orderRef order_display_id}} is on its way to {{customer_name}}.",
      title: "Order {{orderRef order_display_id}} is fulfilled",
      body: `${greeting("admin_first_name")}
<p>Order <strong>{{orderRef order_display_id}}</strong> for {{customer_name}} is fulfilled.{{#if tracking_number}} {{#if carrier_name}}{{carrier_name}} {{/if}}tracking: <strong>{{tracking_number}}</strong>.{{/if}}</p>
{{#if tracking_url}}${button("{{tracking_url}}", "Track the parcel")}{{/if}}
{{#if shipping_address_line1}}<p style="color:#555555;font-size:14px;"><strong style="color:#1f1f1f;">Going to</strong><br>{{shipping_address_line1}}{{#if shipping_address_line2}}, {{shipping_address_line2}}{{/if}}<br>{{shipping_city}} {{shipping_postal_code}} {{shipping_country}}</p>{{/if}}`,
    }),
  },
  {
    // sender: send-partner-order-email.ts (cancelled)
    template_key: "partner-order-cancelled",
    name: "Order cancelled (shop owner)",
    description: "To the shop's admins when an order is cancelled.",
    template_type: "order",
    audience: "shop_owner",
    subject: "Order {{orderRef order_display_id}} was cancelled",
    html_content: layout({
      preheader: "Order {{orderRef order_display_id}} was cancelled.",
      title: "Order {{orderRef order_display_id}} was cancelled",
      body: `${greeting("admin_first_name")}
<p>Order <strong>{{orderRef order_display_id}}</strong> for {{customer_name}} was cancelled.{{#if cancellation_reason}} Reason: {{cancellation_reason}}.{{/if}}</p>
{{#if refund_amount}}<p>{{refund_amount}} is to be refunded to the buyer.</p>{{/if}}`,
    }),
  },
]
