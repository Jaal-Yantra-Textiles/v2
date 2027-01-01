import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates";
import { MedusaError } from "@medusajs/framework/utils";
import {
  ORDER_REFUNDED_FROM,
  ORDER_REFUNDED_HTML,
  ORDER_REFUNDED_SUBJECT,
  ORDER_REFUNDED_VARIABLES,
} from "../lib/payments/order-refunded-template";
import {
  ORDER_CREDIT_APPLIED_FROM,
  ORDER_CREDIT_APPLIED_HTML,
  ORDER_CREDIT_APPLIED_SUBJECT,
  ORDER_CREDIT_APPLIED_VARIABLES,
} from "../lib/payments/order-credit-applied-template";
import {
  STORE_CREDIT_GIVEN_FROM,
  STORE_CREDIT_GIVEN_HTML,
  STORE_CREDIT_GIVEN_SUBJECT,
  STORE_CREDIT_GIVEN_TEMPLATE,
  STORE_CREDIT_GIVEN_VARIABLES,
} from "../lib/store-credit/store-credit-given-template";

export const emailTemplatesData = [
  {
    name: "Order Confirmation",
    template_key: "order-placed",
    from: "updates@updates.jaalyantra.com",
    subject: "Order Confirmation - Order {{order_display_id}}{{#if partner_name}} · {{partner_name}}{{/if}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          {{#if partner_name}}
          <p style="color: #999999; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px;">{{partner_name}}</p>
          {{/if}}
          <h1 style="color: #28a745; font-size: 24px; margin-bottom: 20px;">Order Confirmation</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">
            Hi {{customer_first_name}},
          </p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            Thank you for your order{{#if partner_name}} with {{partner_name}}{{/if}}! We have received it and will process it shortly.
          </p>
          <div style="margin-top: 20px; padding: 15px; background-color: #f8f9fa; border-radius: 4px;">
            <h3 style="color: #333333; font-size: 18px; margin-bottom: 10px;">Order {{order_display_id}}</h3>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;">Items: {{item_count}}</p>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;">Total: {{order_total}}</p>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;">Email: {{order_email}}</p>
          </div>
          {{#if store_url}}
          <div style="margin: 28px 0; text-align: center;">
            <a href="{{store_url}}" style="background-color: #28a745; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold;">
              {{#if partner_name}}Visit {{partner_name}}{{else}}Visit our store{{/if}}
            </a>
          </div>
          {{/if}}
          <p style="color: #999999; font-size: 14px; margin-top: 20px;">
            We'll send you another email when your order ships.
          </p>
          {{#if partner_name}}
          <p style="color: #cccccc; font-size: 12px; margin-top: 24px; border-top: 1px solid #eeeeee; padding-top: 16px;">
            &copy; {{current_year}} {{partner_name}}
          </p>
          {{/if}}
        </div>
      </div>
    `,
    variables: {
      customer_first_name: "Customer's first name",
      order_display_id: "Order display ID (already prefixed with #)",
      order_total: "Order total amount (formatted)",
      order_email: "Customer email",
      item_count: "Number of line items",
      partner_name: "Partner / store name (optional)",
      store_url: "Partner storefront URL (optional)",
      current_year: "Current year"
    },
    template_type: "order_confirmation",
    is_active: true
  },
  {
    name: "Password Reset",
    template_key: "password-reset",
    from: "updates@updates.jaalyantra.com",
    subject: "Password Reset Request",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #333333; font-size: 24px; margin-bottom: 20px;">Password Reset</h1>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            You have requested to reset your password. Please click the link below to reset your password.
          </p>
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{reset_url}}" style="background-color: #007bff; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold;">
              Reset Password
            </a>
          </div>
          <p style="color: #999999; font-size: 14px; margin-top: 20px;">
            If you did not request this password reset, please ignore this email.
          </p>
          <p style="color: #999999; font-size: 12px; margin-top: 10px;">
            This link works once and expires in 15 minutes. You can also sign in with a code sent to your email, no password needed.
          </p>
        </div>
      </div>
    `,
    variables: {
      reset_url: "Password reset URL with token (on the store the customer asked from)",
      store_name: "Partner store the customer asked from; empty for the main store"
    },
    template_type: "password_reset",
    is_active: true
  },
  {
    name: "Welcome Email",
    template_key: "customer-created",
    from: "updates@updates.jaalyantra.com",
    subject: "Welcome to {{company_name}}!",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #28a745; font-size: 24px; margin-bottom: 20px;">Welcome!</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">
            Hi {{customer_name}},
          </p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            Welcome to our store! Your account has been successfully created. You can now start shopping and enjoy our services.
          </p>
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{store_url}}" style="background-color: #28a745; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold;">
              Start Shopping
            </a>
          </div>
          <p style="color: #999999; font-size: 14px; margin-top: 20px;">
            If you have any questions, feel free to contact our support team.
          </p>
        </div>
      </div>
    `,
    variables: {
      customer_name: "Customer's name",
      company_name: "Company name",
      store_url: "Store URL"
    },
    template_type: "customer_created",
    is_active: true
  },
  {
    name: "General Notification",
    template_key: "general",
    from: "updates@updates.jaalyantra.com",
    subject: "{{title}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #333333; font-size: 24px; margin-bottom: 20px;">{{title}}</h1>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            {{message}}
          </p>
          {{#if additional_content}}
          <div style="margin-top: 20px; padding: 15px; background-color: #f8f9fa; border-radius: 4px; font-size: 14px; color: #495057;">
            {{additional_content}}
          </div>
          {{/if}}
        </div>
      </div>
    `,
    variables: {
      title: "Notification title",
      message: "Notification message",
      additional_content: "Optional additional content"
    },
    template_type: "general",
    is_active: true
  },
  {
    name: "Blog Subscriber Email",
    template_key: "blog-subscriber",
    from: "updates@updates.jaalyantra.com",
    subject: "New Blog Post: {{blog_title}}",
    html_content: `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>{{blog_title}} - Jaal Yantra Textiles</title>
      </head>
      <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f5f3ef; color: #1a1a1e;">
        <div style="max-width: 620px; margin: 0 auto; background-color: #ffffff;">

          <!-- Masthead: slim indigo rule + wordmark -->
          <div style="height: 4px; background-color: #33348e;"></div>
          <div style="padding: 28px 36px 22px 36px; border-bottom: 1px solid #ece9e3;">
            <p style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 20px; font-weight: 700; letter-spacing: -0.01em; color: #1a1a1e;">
              Jaal Yantra Textiles
            </p>
            <p style="margin: 4px 0 0 0; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #8a8880;">
              Notes from the loom
            </p>
          </div>

          <!-- Greeting -->
          <div style="padding: 30px 36px 6px 36px;">
            <p style="margin: 0; font-size: 16px; line-height: 1.6; color: #33323a;">
              Hello {{first_name}},
            </p>
            <p style="margin: 12px 0 0 0; font-size: 15px; line-height: 1.7; color: #6b6a73;">
              Something new from our textile world — we thought you'd want to read it first.
            </p>
          </div>

          {{#if custom_message}}
          <!-- Personal note -->
          <div style="margin: 22px 36px 0 36px; padding: 16px 20px; background-color: #f6f5fb; border-left: 3px solid #33348e; border-radius: 6px;">
            <p style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-style: italic; font-size: 15px; line-height: 1.7; color: #3a3947;">
              {{custom_message}}
            </p>
          </div>
          {{/if}}

          <!-- Article -->
          <div style="padding: 28px 36px 8px 36px;">
            <h1 style="margin: 0 0 18px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 26px; font-weight: 700; line-height: 1.25; letter-spacing: -0.01em; color: #16151b;">
              {{blog_title}}
            </h1>
            <div style="font-size: 15px; line-height: 1.75; color: #454550;">
              {{{blog_content}}}
            </div>

            <!-- Read full article -->
            <div style="margin: 32px 0 8px 0;">
              <a href="{{blog_url}}" style="display: inline-block; background-color: #33348e; color: #ffffff; text-decoration: none; padding: 13px 30px; border-radius: 8px; font-weight: 600; font-size: 15px;">
                Read the full article &rarr;
              </a>
            </div>

            {{#if blog_tags}}
            <div style="margin-top: 26px; padding-top: 18px; border-top: 1px solid #ece9e3;">
              <p style="margin: 0 0 10px 0; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #8a8880;">Topics</p>
              {{#each blog_tags}}
              <span style="display: inline-block; background-color: #f0eef8; color: #33348e; padding: 4px 11px; border-radius: 999px; font-size: 12px; font-weight: 500; margin: 0 6px 6px 0;">{{this}}</span>
              {{/each}}
            </div>
            {{/if}}
          </div>

          <!-- Two doors: shop + create -->
          <div style="margin: 14px 36px 0 36px; padding: 26px 24px; background-color: #faf9f6; border: 1px solid #ece9e3; border-radius: 10px; text-align: center;">
            <p style="margin: 0 0 18px 0; font-size: 13px; letter-spacing: 0.06em; text-transform: uppercase; color: #8a8880;">Two ways to go further</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin: 0 auto;">
              <tr>
                <td style="padding: 6px 8px;">
                  <a href="{{shop_url}}" style="display: inline-block; background-color: #16151b; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 14px;">
                    Shop at cicilabel.com
                  </a>
                </td>
                <td style="padding: 6px 8px;">
                  <a href="{{create_url}}" style="display: inline-block; background-color: #ffffff; color: #16151b; text-decoration: none; padding: 11px 23px; border: 1px solid #d7d4cc; border-radius: 8px; font-weight: 600; font-size: 14px;">
                    Create at jaalyantra.com
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin: 16px 0 0 0; font-size: 13px; line-height: 1.6; color: #6b6a73;">
              Buy finished pieces at <strong style="color:#16151b;">cicilabel.com</strong>, or design &amp; produce something new at <strong style="color:#16151b;">jaalyantra.com</strong>.
            </p>
          </div>

          <!-- Sign-off: Saransh from JYT -->
          <div style="padding: 26px 36px 8px 36px; border-top: 1px solid #ece9e3;">
            <p style="margin: 0 0 8px 0; font-size: 13px; color: #8a8880;">
              Sent by
            </p>
            <p style="margin: 0; font-size: 15px; line-height: 1.6; color: #33323a;">
              Hey, it's <strong style="color:#16151b;">Saransh</strong> from JYT
            </p>
            <p style="margin: 4px 0 0 0; font-size: 13px; line-height: 1.5; color: #8a8880;">
              {{custom_message}}
            </p>
          </div>

          <!-- Footer -->
          <div style="padding: 22px 36px 30px 36px; border-top: 1px solid #ece9e3;">
            <p style="margin: 0 0 6px 0;">
              <a href="{{website_url}}" style="color: #33348e; text-decoration: none; font-weight: 500; font-size: 13px;">Visit our website &rarr;</a>
            </p>
            <p style="margin: 12px 0 0 0; font-size: 11px; line-height: 1.5; color: #a3a19a;">
              You're receiving this because you subscribed to Jaal Yantra Textiles updates.
              <a href="{{unsubscribe_url}}" style="color: #8a8880; text-decoration: underline;">Unsubscribe</a>
              &nbsp;&middot;&nbsp; &copy; {{current_year}} Jaal Yantra Textiles.
            </p>
          </div>
        </div>
      </body>
      </html>
    `,
    variables: {
      blog_title: "Blog post title",
      blog_content: "Blog post HTML content from TipTap editor",
      blog_url: "URL to the full blog post (carries UTM source/medium)",
      blog_tags: "Array of blog tags",
      first_name: "Subscriber's first name",
      last_name: "Subscriber's last name",
      email: "Subscriber's email address",
      custom_message: "Optional personal note from the sender (per-send)",
      shop_url: "cicilabel.com storefront link (UTM-tagged)",
      create_url: "jaalyantra.com create/design link (UTM-tagged)",
      unsubscribe_url: "URL to unsubscribe from blog emails",
      website_url: "Main website URL (UTM-tagged)",
      current_year: "Current year for copyright"
    },
    template_type: "blog_subscriber",
    is_active: true
  },
  {
    name: "Agreement Invitation",
    template_key: "agreement-invitation",
    from: "updates@updates.jaalyantra.com",
    subject: "Agreement Review Required: {{agreement_title}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <!-- Header -->
          <div style="text-align: center; margin-bottom: 30px;">
            <h1 style="color: #333333; font-size: 24px; margin-bottom: 10px;">Agreement Review Required</h1>
            <p style="color: #666666; font-size: 16px; margin: 0;">{{agreement_title}}</p>
          </div>
          
          <!-- Greeting -->
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">
            Hello {{first_name}} {{last_name}},
          </p>
          
          <!-- Main Content -->
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            You have been invited to review and respond to an important agreement. Please take a moment to review the details and provide your response.
          </p>
          
          <!-- Agreement Details -->
          <div style="margin: 25px 0; padding: 20px; background-color: #f8f9fa; border-radius: 6px; border-left: 4px solid #007bff;">
            <h3 style="color: #333333; font-size: 18px; margin: 0 0 10px 0;">{{agreement_title}}</h3>
            <p style="color: #666666; font-size: 14px; margin: 0 0 8px 0;"><strong>Subject:</strong> {{agreement_subject}}</p>
            {{#if agreement_content}}
            <p style="color: #666666; font-size: 14px; margin: 0 0 8px 0;"><strong>Content:</strong> {{{agreement_content}}}</p>
            {{/if}}
          </div>
          
          <!-- Call to Action -->
          <div style="margin: 35px 0; text-align: center;">
            <a href="{{agreement_url}}" style="background: linear-gradient(135deg, #007bff 0%, #0056b3 100%); color: white; padding: 15px 30px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold; font-size: 16px; box-shadow: 0 2px 4px rgba(0,123,255,0.3); transition: all 0.3s ease;">
              View Agreement
            </a>
          </div>
          
          <!-- Additional Instructions -->
          <div style="margin-top: 25px; padding: 15px; background-color: #fff3cd; border-radius: 4px; border: 1px solid #ffeaa7;">
            <p style="color: #856404; font-size: 14px; margin: 0; line-height: 1.5;">
              <strong>Important:</strong> Please review the agreement carefully and provide your response. If you have any questions or concerns, please contact us.
            </p>
          </div>
          
          <!-- Footer -->
          <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #e9ecef;">
            <p style="color: #999999; font-size: 12px; margin: 0; line-height: 1.4;">
              This agreement invitation was sent to {{email}}. If you received this email in error, please contact us immediately.
            </p>
            <p style="color: #999999; font-size: 12px; margin: 8px 0 0 0; line-height: 1.4;">
              &copy; {{current_year}} Jaal Yantra Textiles. All rights reserved. | <a href="{{website_url}}" style="color: #999999;">{{website_url}}</a>
            </p>
          </div>
        </div>
      </div>
    `,
    variables: {
      agreement_title: "Agreement title",
      agreement_content: "Agreement HTML content",
      agreement_subject: "Agreement subject/description", 
      agreement_id: "Agreement ID",
      first_name: "Person's first name",
      last_name: "Person's last name",
      email: "Person's email address",
      person_id: "Person ID",
      response_id: "Agreement response ID",
      agreement_url: "URL to view and respond to the agreement with access token",
      website_url: "Main website URL",
      current_year: "Current year for copyright"
    },
    template_type: "agreement_invitation",
    is_active: true
  },
    {
    name: "Shipment Shipped",
    template_key: "order-shipment-created",
    from: "updates@updates.jaalyantra.com",
    subject: "Your order {{order_id}} just shipped 🚚",
    html_content: `
      <!doctype html>
      <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>
            html, body { margin: 0; padding: 0; }
            body { width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
            table { border-collapse: collapse; }
            img { border: 0; outline: none; text-decoration: none; }
            * { box-sizing: border-box; }

            .font-sans { font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; }
            .w-full { width: 100%; }
            .max-w-2xl { max-width: 672px; }
            .mx-auto { margin-left: auto; margin-right: auto; }

            .bg-white { background-color: #ffffff; }
            .bg-slate-50 { background-color: #f8fafc; }
            .bg-slate-100 { background-color: #f1f5f9; }
            .bg-slate-900 { background-color: #0f172a; }
            .bg-indigo-900 { background-color: #312e81; }

            .text-white { color: #ffffff; }
            .text-slate-900 { color: #0f172a; }
            .text-slate-800 { color: #1f2937; }
            .text-slate-700 { color: #334155; }
            .text-slate-600 { color: #475569; }
            .text-slate-500 { color: #64748b; }
            .text-slate-200 { color: #e2e8f0; }
            .text-indigo-200 { color: #c7d2fe; }
            .text-indigo-600 { color: #4f46e5; }

            .text-xs { font-size: 12px; line-height: 16px; }
            .text-sm { font-size: 14px; line-height: 20px; }
            .text-base { font-size: 16px; line-height: 24px; }
            .text-3xl { font-size: 30px; line-height: 36px; }

            .font-medium { font-weight: 500; }
            .font-semibold { font-weight: 600; }

            .uppercase { text-transform: uppercase; }
            .tracking-wide { letter-spacing: 0.025em; }
            .tracking-widest { letter-spacing: 0.1em; }

            .leading-relaxed { line-height: 1.625; }

            .p-4 { padding: 16px; }
            .p-6 { padding: 24px; }
            .p-8 { padding: 32px; }
            .px-3 { padding-left: 12px; padding-right: 12px; }
            .px-4 { padding-left: 16px; padding-right: 16px; }
            .px-5 { padding-left: 20px; padding-right: 20px; }
            .px-6 { padding-left: 24px; padding-right: 24px; }
            .py-1 { padding-top: 4px; padding-bottom: 4px; }
            .py-2 { padding-top: 8px; padding-bottom: 8px; }
            .py-4 { padding-top: 16px; padding-bottom: 16px; }
            .py-10 { padding-top: 40px; padding-bottom: 40px; }

            .mt-1 { margin-top: 4px; }
            .mt-3 { margin-top: 12px; }
            .mt-6 { margin-top: 24px; }
            .mt-8 { margin-top: 32px; }
            .mt-10 { margin-top: 40px; }
            .mb-2 { margin-bottom: 8px; }

            .rounded-full { border-radius: 9999px; }
            .rounded-xl { border-radius: 12px; }
            .rounded-2xl { border-radius: 16px; }

            .border { border-width: 1px; border-style: solid; }
            .border-slate-200 { border-color: #e2e8f0; }
            .border-t { border-top-width: 1px; border-top-style: solid; }
            .border-b { border-bottom-width: 1px; border-bottom-style: solid; }

            .text-left { text-align: left; }
            .text-right { text-align: right; }
            .text-center { text-align: center; }
            .align-top { vertical-align: top; }

            .inline-flex { display: inline-flex; }
            .flex { display: flex; }
            .flex-wrap { flex-wrap: wrap; }
            .items-center { align-items: center; }
            .justify-between { justify-content: space-between; }

            .shadow-xl { box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04); }
          </style>
        </head>
        <body class="bg-slate-100 font-sans" style="margin:0; padding:0;">
      <div class="bg-slate-100 py-10">
        <table class="w-full max-w-2xl mx-auto bg-white shadow-xl rounded-2xl overflow-hidden font-sans">
          <thead>
            <tr class="bg-slate-900">
              <th class="p-8 text-left">
                <p class="text-sm uppercase tracking-widest text-indigo-200">Jaal Yantra Textiles</p>
                <h1 class="text-white text-3xl font-semibold mt-3">Shipment update</h1>
                <p class="text-slate-200 text-sm mt-1">Order {{order_id}} • {{formatDate order_date}}</p>
              </th>
              <th class="p-8 text-right align-top">
                <span class="inline-flex items-center px-4 py-2 rounded-full text-xs font-semibold text-white {{status_badge_class}}">
                  {{capitalize shipment_status}}
                </span>
              </th>
            </tr>
          </thead>

          <tbody>
            <tr>
              <td colspan="2" class="p-8">
                <p class="text-slate-700 text-base leading-relaxed">{{status_copy}}</p>

                {{#if tracking_numbers.length}}
                <div class="mt-8">
                  <p class="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-2">Tracking numbers</p>
                  <div class="flex flex-wrap gap-2">
                    {{#each tracking_numbers}}
                      <span class="px-3 py-1 text-sm font-medium bg-slate-100 text-slate-700 rounded-full">{{this}}</span>
                    {{/each}}
                  </div>
                </div>
                {{/if}}

                {{#if tracking_links.length}}
                <div class="mt-6 space-y-3">
                  {{#each tracking_links}}
                    <a href="{{url}}" class="flex items-center justify-between px-5 py-4 border border-slate-200 rounded-xl hover:border-indigo-500 transition-colors">
                      <span>
                        <p class="text-sm text-slate-500 uppercase tracking-wide">{{label}}</p>
                        <p class="text-base font-semibold text-slate-800">{{url}}</p>
                      </span>
                      <span class="text-indigo-600 text-sm font-semibold">Track →</span>
                    </a>
                  {{/each}}
                </div>
                {{/if}}

                <div class="mt-10 bg-slate-50 rounded-2xl">
                  <div class="px-6 py-4 border-b border-slate-200 flex justify-between text-xs font-semibold text-slate-500 uppercase tracking-widest">
                    <span>Items in this shipment</span>
                    <span>Qty</span>
                  </div>
                  {{#each items}}
                  <div class="px-6 py-4 flex justify-between items-center border-b border-slate-200 last:border-0">
                    <div>
                      <p class="text-slate-900 font-medium">{{title}}</p>
                      {{#if sku}}
                        <p class="text-xs text-slate-500 mt-1">SKU: {{sku}}</p>
                      {{/if}}
                    </div>
                    <p class="text-slate-700 font-semibold">{{quantity}}</p>
                  </div>
                  {{/each}}
                </div>

                <div class="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div class="p-6 border border-slate-200 rounded-2xl">
                    <p class="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-3">Shipping to</p>
                    <p class="text-slate-900 font-semibold">{{shipping_address.first_name}} {{shipping_address.last_name}}</p>
                    <p class="text-slate-600 text-sm leading-relaxed mt-1">
                      {{shipping_address.address_1}}<br/>
                      {{#if shipping_address.address_2}}{{shipping_address.address_2}}<br/>{{/if}}
                      {{shipping_address.city}}, {{shipping_address.postal_code}}<br/>
                      {{shipping_address.country_code}}
                    </p>
                    {{#if shipping_address.phone}}
                      <p class="text-slate-500 text-sm mt-3">Phone: {{shipping_address.phone}}</p>
                    {{/if}}
                  </div>

                  <div class="p-6 border border-slate-200 rounded-2xl bg-slate-50">
                    <p class="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-3">Order summary</p>
                    <dl class="space-y-2 text-sm text-slate-600">
                      <div class="flex justify-between">
                        <dt>Subtotal</dt>
                        <dd>{{formatMoney order_totals.currency_code order_totals.subtotal}}</dd>
                      </div>
                      <div class="flex justify-between">
                        <dt>Shipping</dt>
                        <dd>{{formatMoney order_totals.currency_code order_totals.shipping_total}}</dd>
                      </div>
                      <div class="flex justify-between">
                        <dt>Tax</dt>
                        <dd>{{formatMoney order_totals.currency_code order_totals.tax_total}}</dd>
                      </div>
                      <div class="flex justify-between text-base font-semibold text-slate-900 pt-2 border-t border-slate-200">
                        <dt>Total</dt>
                        <dd>{{formatMoney order_totals.currency_code order_totals.total}}</dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <p class="mt-10 text-xs text-slate-500 text-center">
                  Need help? Reply to this email or reach us at support@jyt.com
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
        </body>
      </html>
    `,
    variables: {
      customer_name: "Customer name",
      order_id: "Order display ID",
      order_date: "ISO timestamp",
      status_copy: "Status description",
      status_badge_class: "Tailwind class for badge background",
      shipment_status: "'shipped' or 'delivered'",
      tracking_numbers: "Array<string>",
      tracking_links: "Array<{ url: string; label: string }>",
      items: "Array<{ id; title; sku; quantity }>",
      shipping_address: "Structured address object",
      order_totals: "Totals object with subtotal/shipping_total/tax_total/total/currency_code"
    },
    template_type: "shipment_update",
    is_active: true
  },
  {
    name: "Shipment Delivered",
    template_key: "order-shipment-delivered",
    from: "updates@updates.jaalyantra.com",
    subject: "Delivered: order {{#if order_display}}{{order_display}}{{else}}#{{order_id}}{{/if}} 📦",
    html_content: `
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light only" />
    <title>Your order has arrived</title>
  </head>
  <body style="margin:0; padding:0; background-color:#f4f2ee; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; opacity:0;">Order {{#if order_display}}{{order_display}}{{else}}#{{order_id}}{{/if}} has arrived. We hope you love it.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px; background-color:#ffffff; border-radius:12px; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#1c1b19;">

            <tr>
              <td style="padding:36px 36px 8px 36px;">
                <p style="margin:0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#2f6b4f; font-weight:600;">Delivered</p>
                <h1 style="margin:10px 0 0 0; font-size:28px; line-height:34px; font-weight:600; color:#1c1b19;">Your order has arrived</h1>
                <p style="margin:12px 0 0 0; font-size:15px; line-height:23px; color:#55524c;">
                  Hi {{customer_name}}, order <strong style="color:#1c1b19;">{{#if order_display}}{{order_display}}{{else}}#{{order_id}}{{/if}}</strong> was delivered{{#if delivered_at}} on {{formatDate delivered_at dateStyle="long"}}{{/if}}. We hope you love it.
                </p>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 0 36px;">
                <p style="margin:0 0 8px 0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#8a867e; font-weight:600;">In this delivery</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  {{#each items}}
                  <tr>
                    <td style="padding:12px 0; border-top:1px solid #ece9e3; font-size:15px; line-height:21px; color:#1c1b19;">{{title}}</td>
                    <td align="right" style="padding:12px 0 12px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:21px; color:#8a867e; white-space:nowrap;">&times; {{quantity}}</td>
                  </tr>
                  {{/each}}
                </table>
              </td>
            </tr>

            {{#if shipping_address}}
            <tr>
              <td style="padding:24px 36px 0 36px;">
                <p style="margin:0 0 8px 0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#8a867e; font-weight:600;">Delivered to</p>
                <p style="margin:0; font-size:14px; line-height:21px; color:#55524c;">
                  <span style="color:#1c1b19; font-weight:600;">{{shipping_address.first_name}} {{shipping_address.last_name}}</span><br />
                  {{shipping_address.address_1}}<br />
                  {{#if shipping_address.address_2}}{{shipping_address.address_2}}<br />{{/if}}
                  {{shipping_address.city}} {{shipping_address.postal_code}}{{#if shipping_address.country_code}}, <span style="text-transform:uppercase;">{{shipping_address.country_code}}</span>{{/if}}
                </p>
              </td>
            </tr>
            {{/if}}

            <tr>
              <td style="padding:28px 36px 36px 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee; border-radius:10px;">
                  <tr>
                    <td style="padding:18px 20px; font-size:14px; line-height:21px; color:#55524c;">
                      <strong style="color:#1c1b19;">Something not right?</strong> Just reply to this email and we will sort it out.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

          </table>
          <p style="margin:20px 0 0 0; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:12px; line-height:18px; color:#8a867e;">
            Jaal Yantra Textiles &middot; Handmade with care
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
    `,
    variables: {
      customer_name: "Customer name",
      order_id: "Order display ID (bare number)",
      order_display: "Order label ready to print, e.g. #5022",
      delivered_at: "ISO timestamp the parcel was delivered",
      order_date: "ISO timestamp the order was placed",
      status_copy: "Status description",
      status_badge_class: "Tailwind class for badge background",
      shipment_status: "'shipped' or 'delivered'",
      items: "Array<{ title; sku; quantity }>",
      shipping_address: "Structured address object",
      order_totals: "Totals object with subtotal/shipping_total/tax_total/total/currency_code"
    },
    template_type: "shipment_update",
    is_active: true
  },
  {
    name: "Design Assigned to Customer",
    template_key: "design-assigned",
    /*
     * 🔴 `jaalyantra.com`, NOT `jyt.com`. The live row was corrected to
     * designs@jaalyantra.com; this spec still said jyt.com, so pushing a
     * redesign with overwrite=true would have silently regressed the sending
     * domain on a template that mails real clients. A seed spec that has
     * drifted from prod is not dormant — it is loaded and waiting.
     */
    from: "updates@updates.jaalyantra.com",
    /*
     * Says the design is LODGED, not finished.
     *
     * The old subject was "Your custom design is ready" and the body told the
     * client their design was complete and invited them to open the editor —
     * sent at the moment the design is first created for them. It announced an
     * ending at a beginning, and promised nothing further, so a client heard
     * "ready" and then heard nothing for weeks while we sourced cloth and
     * found a maker.
     *
     * What it says instead is what actually happens next: we look for the
     * material, we find the maker, and we write again as each of those lands.
     * Those two mails already exist — `design-materials-delivered` (#2111) and
     * `design-production-started` — so this is a promise the platform keeps.
     *
     * ⚠️ No dates. We do not know when cloth will be found, and a date here is
     * a promise made by a template rather than by a person.
     *
     * Variables are limited to the four `send-design-assigned-email` actually
     * supplies (customer_name, design_name, design_url, design_status). A
     * fifth would render empty.
     */
    /*
     * 2026-10-28: now the WELCOME LETTER — sent whenever a customer is
     * associated with a design (create-with-customer, or attach afterwards),
     * walking through the whole process. The internal status line was dropped:
     * "Status: Conceptual" means nothing to a client. Mirrors the live row.
     */
    subject: "Welcome to Jaal Yantra: how {{design_name}} gets made",
    html_content: `
      <div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">
        <h1 style="font-size:18px;margin:0 0 12px">Welcome to Jaal Yantra</h1>
        <p style="font-size:14px;line-height:1.6;color:#3f3f46">
          Hi {{customer_name}}, thank you for choosing to have <strong>{{design_name}}</strong> made with us. It is with us now, and this is how it will come to life.
        </p>
        <div style="background:#f4f4f5;padding:16px 18px;border-radius:10px;margin:16px 0">
          <p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0 0 10px"><strong>How it works</strong></p>
          <p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0 0 8px">
            <strong>1. Your design.</strong> We confirm the shape, the cloth and your measurements with you.
          </p>
          <p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0 0 8px">
            <strong>2. Your order.</strong> We send you a secure link with the price. A deposit is what starts the work.
          </p>
          <p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0 0 8px">
            <strong>3. Cloth and maker.</strong> We source the cloth from the mills and weavers who make it, and place your piece with the artisan who will cut and stitch it by hand.
          </p>
          <p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0 0 8px">
            <strong>4. You approve it.</strong> When it is finished we email you photos and a link. You approve it, or tell us what to change.
          </p>
          <p style="font-size:13px;line-height:1.7;color:#3f3f46;margin:0">
            <strong>5. Balance and delivery.</strong> Once you approve, you pay the balance and we send the piece to you.
          </p>
        </div>
        <p style="font-size:14px;line-height:1.6;color:#3f3f46">
          We will write to you as each step happens. Some of them take a little time, and we would rather tell you when something is true than guess at a date now.
        </p>
        {{#if design_url}}
        <p style="font-size:13px;margin:18px 0 0"><a href="{{design_url}}" style="color:#18181b">View your design</a></p>
        {{/if}}
        <p style="font-size:12px;color:#a1a1aa;margin-top:24px">
          If you have a question at any point, just reply to this email.<br/>Jaal Yantra Textiles
        </p>
      </div>
`,
    variables: {
      customer_name: "Customer's first name",
      design_name: "Name of the assigned design",
      design_url: "URL to the design editor (optional)",
      design_status: "Current status of the design (optional)",
    },
    template_type: "design_assigned",
    is_active: true
  },
  {
    name: "Design Assigned — Returning Customer",
    template_key: "design-assigned-returning",
    /*
     * Founder 2026-12-20: a customer who already got the "how it works"
     * welcome (design-assigned) gets this short one for later designs.
     * Chosen in lib/returning-design-customer.ts; if this row is missing the
     * full welcome is sent instead.
     */
    from: "updates@updates.jaalyantra.com",
    subject: "Welcome back, {{customer_name}}: we have {{design_name}}",
    html_content: `
<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">
  <h1 style="font-size:18px;margin:0 0 12px">Welcome back, {{customer_name}}</h1>
  <p style="font-size:14px;line-height:1.6;color:#3f3f46">
    Thank you for coming back to us. We have <strong>{{design_name}}</strong> with us now.
  </p>
  <p style="font-size:14px;line-height:1.6;color:#3f3f46">
    You know how this works, so we will keep it short: we confirm the design with you, send your order link, make it, show you photos to approve, and then send it once the balance is paid.
  </p>
  <p style="font-size:14px;line-height:1.6;color:#3f3f46">
    We will write to you as each step happens.
  </p>
  {{#if design_url}}<p style="margin:20px 0"><a href="{{design_url}}" style="background:#18181b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block">View your design</a></p>{{/if}}
  <p style="font-size:12px;color:#a1a1aa;margin-top:24px">
    If you have a question at any point, just reply to this email.<br/>Jaal Yantra Textiles
  </p>
</div>

    `,
    variables: {
      customer_name: "Customer's first name",
      design_name: "Name of the assigned design(s)",
      design_url: "URL to the design (optional)",
    },
    template_type: "design_assigned",
    is_active: true
  },
  // ── Design Creation ────────────────────────────────────────────────
  {
    name: "Design Created Notification",
    template_key: "design-created",
    from: "updates@updates.jaalyantra.com",
    subject: "New design created: {{design_name}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #6366f1; font-size: 24px; margin-bottom: 20px;">New Design Created</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{partner_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            A new design has been created and assigned to your workspace.
          </p>
          <div style="margin: 20px 0; padding: 20px; background-color: #f0f0ff; border-radius: 6px; border-left: 4px solid #6366f1;">
            <h3 style="color: #4338ca; font-size: 18px; margin: 0 0 8px 0;">{{design_name}}</h3>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;"><strong>Type:</strong> {{design_type}}</p>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;"><strong>Priority:</strong> {{design_priority}}</p>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;"><strong>Status:</strong> {{design_status}}</p>
            {{#if target_date}}<p style="color: #666666; font-size: 14px; margin: 4px 0;"><strong>Target Date:</strong> {{target_date}}</p>{{/if}}
          </div>
          {{#if design_url}}
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{design_url}}" style="background-color: #6366f1; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
              View Design
            </a>
          </div>
          {{/if}}
          <p style="color: #999999; font-size: 14px; margin-top: 24px;">
            Log in to your partner dashboard to review the design details and start working on it.
          </p>
        </div>
      </div>
    `,
    variables: {
      partner_name: "Partner's name",
      design_name: "Design name/title",
      design_type: "Design type (e.g., Fabric, Print, Weave)",
      design_priority: "Priority level (low, medium, high, urgent)",
      design_status: "Current status",
      target_date: "Target completion date (optional)",
      design_url: "URL to the design in partner dashboard (optional)",
    },
    template_type: "design_created",
    is_active: true
  },
  {
    name: "Design Status Updated",
    template_key: "design-status-updated",
    from: "updates@updates.jaalyantra.com",
    subject: "Design update: {{design_name}} is now {{design_status}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #333333; font-size: 24px; margin-bottom: 20px;">Design Status Update</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{recipient_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            The design <strong>{{design_name}}</strong> has been updated.
          </p>
          <div style="margin: 20px 0; padding: 20px; background-color: #f8f9fa; border-radius: 6px;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #666666; font-size: 14px; width: 140px;"><strong>Previous Status:</strong></td>
                <td style="padding: 8px 0; color: #999999; font-size: 14px;">{{previous_status}}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #666666; font-size: 14px;"><strong>New Status:</strong></td>
                <td style="padding: 8px 0; font-size: 14px;">
                  <span style="background-color: #e0f2fe; color: #0369a1; padding: 4px 12px; border-radius: 12px; font-weight: 600;">{{design_status}}</span>
                </td>
              </tr>
              {{#if updated_by}}<tr>
                <td style="padding: 8px 0; color: #666666; font-size: 14px;"><strong>Updated By:</strong></td>
                <td style="padding: 8px 0; color: #333333; font-size: 14px;">{{updated_by}}</td>
              </tr>{{/if}}
            </table>
          </div>
          {{#if design_url}}
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{design_url}}" style="background-color: #0369a1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
              View Design
            </a>
          </div>
          {{/if}}
        </div>
      </div>
    `,
    variables: {
      recipient_name: "Recipient's name (partner or admin)",
      design_name: "Design name",
      previous_status: "Previous status",
      design_status: "New status",
      updated_by: "Name of user who updated (optional)",
      design_url: "URL to the design (optional)",
    },
    template_type: "design_status_updated",
    is_active: true
  },
  {
    name: "Design Inventory Linked",
    template_key: "design-inventory-linked",
    from: "updates@updates.jaalyantra.com",
    subject: "Materials assigned to your design: {{design_name}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #16a34a; font-size: 24px; margin-bottom: 20px;">Materials Assigned</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{customer_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            Inventory materials have been linked to your design <strong>{{design_name}}</strong>. This means your design is progressing toward production.
          </p>
          <div style="margin: 20px 0; padding: 16px; background-color: #f0fdf4; border-radius: 6px; border-left: 4px solid #16a34a;">
            <p style="color: #15803d; font-size: 14px; margin: 0; line-height: 1.5;">
              <strong>Design:</strong> {{design_name}}<br/>
              <strong>Current Status:</strong> {{design_status}}
            </p>
          </div>
          {{#if design_url}}
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{design_url}}" style="background-color: #0369a1; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold; font-size: 16px;">
              View Design
            </a>
          </div>
          {{/if}}
          <p style="color: #999999; font-size: 14px; margin-top: 24px; line-height: 1.5;">
            If you have any questions about your design, reply to this email or contact our support team.
          </p>
        </div>
      </div>
    `,
    variables: {
      customer_name: "Customer's first name",
      design_name: "Design name",
      design_status: "Current design status",
      design_url: "URL to the design (optional)",
    },
    template_type: "design_inventory_linked",
    is_active: true
  },
  {
    name: "Design Production Started",
    template_key: "design-production-started",
    from: "updates@updates.jaalyantra.com",
    subject: "Production has started for your design: {{design_name}}",
    html_content: `
<div
  style="margin:0;padding:0;background:#f3efe7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#18181b;">

  <div style="max-width:620px;margin:0 auto;padding:28px 16px 40px;">

    <!-- Top woven strip -->
    <div
      style="height:10px;margin-bottom:0;background:repeating-linear-gradient(90deg,#33348e 0,#33348e 18px,#e8b84a 18px,#e8b84a 36px,#c6533c 36px,#c6533c 54px,#1d6b63 54px,#1d6b63 72px);border-radius:10px 10px 0 0;">
    </div>

    <!-- Main card -->
    <div
      style="background:#fffdf8;border:1px solid #ded8ca;border-top:0;border-radius:0 0 18px 18px;overflow:hidden;box-shadow:0 10px 30px rgba(35,32,25,0.08);">

      <!-- Header -->
      <div style="padding:34px 32px 28px;background:#33348e;color:#ffffff;position:relative;">

        <div
          style="font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:700;opacity:.75;margin-bottom:18px;">
          JAAL YANTRA / PRODUCTION LOG
        </div>

        <h1 style="font-size:34px;line-height:1.05;margin:0 0 14px;font-weight:800;letter-spacing:-1.5px;">
          It's on the loom.<br>
          <span style="color:#f4c95d;">✦ Production started.</span>
        </h1>

        <p style="font-size:15px;line-height:1.6;margin:0;color:#e9e8ff;">
          Your design has officially moved from idea to making.
        </p>

      </div>

      <!-- Thread divider -->
      <div style="padding:0 32px;">
        <div style="border-bottom:2px dashed #c9c2b4;height:18px;"></div>
      </div>

      <!-- Content -->
      <div style="padding:30px 32px 34px;">

        <p style="font-size:17px;line-height:1.6;margin:0 0 14px;">
          Hi <strong>{{customer_name}}</strong>,
        </p>

        <p style="font-size:15px;line-height:1.75;color:#55514a;margin:0 0 24px;">
          Great news — <strong style="color:#18181b;">{{design_name}}</strong>
          is officially in production.
          Our production partner is now working through the making process,
          turning your design into something you can actually wear.
        </p>

        <!-- Status block -->
        <div style="background:#f1eee6;border:1px solid #ddd6c8;border-radius:14px;padding:20px;margin:24px 0;">

          <div
            style="font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#777168;font-weight:700;margin-bottom:10px;">
            CURRENT THREAD
          </div>

          <div style="font-size:22px;font-weight:800;color:#33348e;margin-bottom:8px;">
            ● In Production
          </div>

          <div style="font-size:13px;line-height:1.5;color:#6a665f;">
            Your production partner is working on your piece.
          </div>

        </div>

        <!-- Little process line -->
        <div style="margin:28px 0 30px;font-size:0;">

          <div style="display:inline-block;width:31%;vertical-align:middle;">
            <div style="height:4px;background:#33348e;border-radius:4px;"></div>
            <div
              style="font-size:10px;margin-top:8px;color:#33348e;font-weight:700;text-transform:uppercase;letter-spacing:.8px;">
              Design
            </div>
          </div>

          <div style="display:inline-block;width:4%;vertical-align:middle;text-align:center;color:#aaa;">
            →
          </div>

          <div style="display:inline-block;width:31%;vertical-align:middle;">
            <div style="height:4px;background:#33348e;border-radius:4px;"></div>
            <div
              style="font-size:10px;margin-top:8px;color:#33348e;font-weight:700;text-transform:uppercase;letter-spacing:.8px;">
              Making
            </div>
          </div>

          <div style="display:inline-block;width:4%;vertical-align:middle;text-align:center;color:#aaa;">
            →
          </div>

          <div style="display:inline-block;width:27%;vertical-align:middle;">
            <div style="height:4px;background:#d8d2c6;border-radius:4px;"></div>
            <div
              style="font-size:10px;margin-top:8px;color:#99938a;font-weight:700;text-transform:uppercase;letter-spacing:.8px;">
              Yours
            </div>
          </div>

        </div>

        <!-- DETAILS -->
        <div style="background:#f1eee6;border:1px solid #ddd6c8;border-radius:14px;padding:18px 20px;margin:24px 0;">
          <div style="font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#777168;font-weight:700;margin-bottom:12px;">YOUR PIECE</div>
          <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;line-height:1.5;color:#18181b;">
            <tr><td style="padding:4px 0;color:#6a665f;width:42%;">Design</td><td style="padding:4px 0;font-weight:700;">{{design_name}}</td></tr>
            {{#if order_ref}}<tr><td style="padding:4px 0;color:#6a665f;">Order</td><td style="padding:4px 0;">{{order_ref}}</td></tr>{{/if}}
            {{#if item_variant}}<tr><td style="padding:4px 0;color:#6a665f;">Size / option</td><td style="padding:4px 0;">{{item_variant}}</td></tr>{{/if}}
            {{#if quantity_label}}<tr><td style="padding:4px 0;color:#6a665f;">Quantity</td><td style="padding:4px 0;">{{quantity_label}}</td></tr>{{/if}}
            {{#if stage_names}}<tr><td style="padding:4px 0;color:#6a665f;">Made in {{stage_count}} stages</td><td style="padding:4px 0;">{{#each stage_names}}{{#unless @first}} → {{/unless}}{{this}}{{/each}}</td></tr>{{/if}}
            {{#if started_on}}<tr><td style="padding:4px 0;color:#6a665f;">Making started</td><td style="padding:4px 0;">{{started_on}}</td></tr>{{/if}}
            {{#if completed_on}}<tr><td style="padding:4px 0;color:#6a665f;">Finished</td><td style="padding:4px 0;">{{completed_on}}</td></tr>{{/if}}
          </table>
        </div>

        {{#if next_steps}}
        <div style="margin:26px 0 6px;">
          <div style="font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#777168;font-weight:700;margin-bottom:12px;">WHAT HAPPENS NEXT</div>
          <ol style="margin:0;padding-left:20px;font-size:14px;line-height:1.6;color:#3f3c37;">
            {{#each next_steps}}<li style="margin:0 0 8px;padding-left:4px;">{{this}}</li>{{/each}}
          </ol>
        </div>
        {{/if}}

        {{#if design_url}}
        <!-- CTA -->
        <div style="text-align:center;margin:30px 0 8px;">

          <a href="{{design_url}}"
            style="display:inline-block;background:#e8b84a;color:#18181b;text-decoration:none;padding:15px 25px;border-radius:999px;font-size:14px;font-weight:800;letter-spacing:.2px;">
            See your design ↗
          </a>

        </div>
        {{/if}}

      </div>

      <!-- Footer -->
      <div style="background:#18181b;padding:24px 32px;color:#ffffff;">

        <div style="font-size:15px;font-weight:800;margin-bottom:7px;">
          JAAL YANTRA
        </div>

        <div style="font-size:12px;line-height:1.6;color:#aaa7a0;">
          Where design meets artisans, materials & making.
        </div>

        <div style="margin-top:18px;font-size:10px;letter-spacing:1.5px;color:#77736c;text-transform:uppercase;">
          DESIGN → SOURCE → MAKE → WEAR
        </div>

      </div>

    </div>

    <!-- Outside footer -->
    <div style="text-align:center;padding:18px 10px 0;font-size:10px;color:#99938a;letter-spacing:.5px;">
      Made with threads, people & a little bit of magic.
    </div>

  </div>

</div>
    `,
    variables: {
      customer_name: "Customer's first name",
      design_name: "Design name",
      design_url: "URL to the design (optional)",
    },
    template_type: "design_production_started",
    is_active: true
  },
  {
    name: "Design Production Completed",
    template_key: "design-production-completed",
    from: "updates@updates.jaalyantra.com",
    subject: "Production complete for your design: {{design_name}}",
    html_content: `
<div style="margin:0;padding:0;background:#f3efe7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#18181b;">
  <div style="max-width:620px;margin:0 auto;padding:28px 16px 40px;">
    <div style="height:10px;background:repeating-linear-gradient(90deg,#33348e 0,#33348e 18px,#e8b84a 18px,#e8b84a 36px,#c6533c 36px,#c6533c 54px,#1d6b63 54px,#1d6b63 72px);border-radius:10px 10px 0 0;"></div>
    <div style="background:#fffdf8;border:1px solid #ded8ca;border-top:0;border-radius:0 0 18px 18px;overflow:hidden;box-shadow:0 10px 30px rgba(35,32,25,0.08);">
      <div style="padding:34px 32px 28px;background:#1d6b63;color:#ffffff;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:700;opacity:.75;margin-bottom:18px;">JAAL YANTRA / PRODUCTION LOG</div>
        <h1 style="font-size:34px;line-height:1.05;margin:0 0 14px;font-weight:800;letter-spacing:-1.5px;">It is made.<br><span style="color:#f4c95d;">✦ Production complete.</span></h1>
        <p style="font-size:15px;line-height:1.6;margin:0;opacity:.9;">The making is finished. Next, we check it and show it to you.</p>
      </div>
      <div style="padding:0 32px;"><div style="border-bottom:2px dashed #c9c2b4;height:18px;"></div></div>
      <div style="padding:30px 32px 34px;">
        <p style="font-size:17px;line-height:1.6;margin:0 0 14px;">Hi <strong>{{customer_name}}</strong>,</p>
        <p style="font-size:15px;line-height:1.75;color:#55514a;margin:0 0 8px;">Your <strong style="color:#18181b;">{{design_name}}</strong> has finished production. Before anything is sent, we check it and send you photos to approve.</p>
        <!-- DETAILS -->
        <div style="background:#f1eee6;border:1px solid #ddd6c8;border-radius:14px;padding:18px 20px;margin:24px 0;">
          <div style="font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#777168;font-weight:700;margin-bottom:12px;">YOUR PIECE</div>
          <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;line-height:1.5;color:#18181b;">
            <tr><td style="padding:4px 0;color:#6a665f;width:42%;">Design</td><td style="padding:4px 0;font-weight:700;">{{design_name}}</td></tr>
            {{#if order_ref}}<tr><td style="padding:4px 0;color:#6a665f;">Order</td><td style="padding:4px 0;">{{order_ref}}</td></tr>{{/if}}
            {{#if item_variant}}<tr><td style="padding:4px 0;color:#6a665f;">Size / option</td><td style="padding:4px 0;">{{item_variant}}</td></tr>{{/if}}
            {{#if quantity_label}}<tr><td style="padding:4px 0;color:#6a665f;">Quantity</td><td style="padding:4px 0;">{{quantity_label}}</td></tr>{{/if}}
            {{#if stage_names}}<tr><td style="padding:4px 0;color:#6a665f;">Made in {{stage_count}} stages</td><td style="padding:4px 0;">{{#each stage_names}}{{#unless @first}} → {{/unless}}{{this}}{{/each}}</td></tr>{{/if}}
            {{#if started_on}}<tr><td style="padding:4px 0;color:#6a665f;">Making started</td><td style="padding:4px 0;">{{started_on}}</td></tr>{{/if}}
            {{#if completed_on}}<tr><td style="padding:4px 0;color:#6a665f;">Finished</td><td style="padding:4px 0;">{{completed_on}}</td></tr>{{/if}}
          </table>
        </div>

        {{#if next_steps}}
        <div style="margin:26px 0 6px;">
          <div style="font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#777168;font-weight:700;margin-bottom:12px;">WHAT HAPPENS NEXT</div>
          <ol style="margin:0;padding-left:20px;font-size:14px;line-height:1.6;color:#3f3c37;">
            {{#each next_steps}}<li style="margin:0 0 8px;padding-left:4px;">{{this}}</li>{{/each}}
          </ol>
        </div>
        {{/if}}

        {{#if design_url}}<p style="margin:26px 0 0;"><a href="{{design_url}}" style="display:inline-block;background:#33348e;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px;">View your design</a></p>{{/if}}
        <p style="font-size:13px;line-height:1.6;color:#8a857c;margin:26px 0 0;">Questions at any point? Just reply to this email.</p>
      </div>
      <div style="background:#18181b;padding:24px 32px;color:#ffffff;">
        <div style="font-size:15px;font-weight:800;margin-bottom:7px;">JAAL YANTRA</div>
        <div style="font-size:12px;line-height:1.6;color:#aaa7a0;">Made with threads, people &amp; a little bit of magic.</div>
        <div style="margin-top:18px;font-size:10px;letter-spacing:1.5px;color:#77736c;text-transform:uppercase;">DESIGN → SOURCE → MAKE → WEAR</div>
      </div>
    </div>
  </div>
</div>
    `,
    variables: {
      customer_name: "Customer's first name",
      design_name: "Design name",
      design_url: "URL to the design (optional)",
    },
    template_type: "design_production_completed",
    is_active: true
  },
  // ── Partner Order Emails ───────────────────────────────────────────
  {
    name: "Partner New Order",
    template_key: "partner-order-placed",
    from: "partner@partner.jaalyantra.com",
    subject: "New order received: #{{order_display_id}}",
    html_content: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f4f4f5;">
        <div style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.08);">
          <div style="background-color: #16a34a; padding: 24px 32px;">
            <p style="color: rgba(255,255,255,0.85); font-size: 12px; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 4px 0;">{{store_name}}</p>
            <h1 style="color: #ffffff; font-size: 22px; margin: 0; font-weight: 600;">New order received</h1>
          </div>
          <div style="padding: 28px 32px;">
            <p style="color: #18181b; font-size: 15px; margin: 0 0 8px 0;">Hi {{partner_name}},</p>
            <p style="color: #52525b; font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">
              You have received a new order on your store <strong>{{store_name}}</strong>. Here are the details.
            </p>
            <div style="border: 1px solid #e4e4e7; border-radius: 10px; padding: 20px; margin-bottom: 24px;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 12px;">
                <span style="color: #71717a; font-size: 13px;">Order</span>
                <span style="color: #18181b; font-size: 14px; font-weight: 600;">#{{order_display_id}}</span>
              </div>
              <table role="presentation" width="100%" style="border-collapse: collapse; font-size: 14px;">
                <tr><td style="padding: 4px 0; color: #71717a;">Customer</td><td align="right" style="padding: 4px 0; color: #18181b;">{{customer_name}}</td></tr>
                <tr><td style="padding: 4px 0; color: #71717a;">Email</td><td align="right" style="padding: 4px 0; color: #18181b;">{{customer_email}}</td></tr>
                <tr><td style="padding: 4px 0; color: #71717a;">Items</td><td align="right" style="padding: 4px 0; color: #18181b;">{{item_count}}</td></tr>
                <tr><td style="padding: 4px 0; color: #71717a;">Payment</td><td align="right" style="padding: 4px 0; color: #18181b; text-transform: capitalize;">{{payment_status}}</td></tr>
              </table>
            </div>
            {{#if items}}
            <h4 style="color: #71717a; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 12px 0;">Order items</h4>
            <table role="presentation" width="100%" style="border-collapse: collapse; margin-bottom: 20px;">
              {{#each items}}
              <tr>
                <td width="60" valign="top" style="padding: 12px 0; border-bottom: 1px solid #f4f4f5;">
                  {{#if thumbnail}}
                  <img src="{{thumbnail}}" width="48" height="48" alt="" style="width: 48px; height: 48px; border-radius: 8px; object-fit: cover; display: block; border: 1px solid #e4e4e7;" />
                  {{else}}
                  <div style="width: 48px; height: 48px; border-radius: 8px; background-color: #f4f4f5; border: 1px solid #e4e4e7;"></div>
                  {{/if}}
                </td>
                <td valign="top" style="padding: 12px 0 12px 12px; border-bottom: 1px solid #f4f4f5;">
                  <div style="color: #18181b; font-size: 14px; font-weight: 600; line-height: 1.3;">{{title}}</div>
                  {{#if variant_title}}<div style="color: #a1a1aa; font-size: 12px; margin-top: 2px;">{{variant_title}}</div>{{/if}}
                  <div style="color: #a1a1aa; font-size: 12px; margin-top: 2px;">Qty {{quantity}}</div>
                </td>
                <td valign="top" align="right" style="padding: 12px 0; border-bottom: 1px solid #f4f4f5; color: #18181b; font-size: 14px; font-weight: 600; white-space: nowrap;">{{price}}</td>
              </tr>
              {{/each}}
              <tr>
                <td colspan="2" style="padding: 14px 0 0 0; color: #18181b; font-size: 15px; font-weight: 700;">Total</td>
                <td align="right" style="padding: 14px 0 0 0; color: #16a34a; font-size: 15px; font-weight: 700; white-space: nowrap;">{{order_total}}</td>
              </tr>
            </table>
            {{/if}}
            {{#if order_url}}
            <div style="margin: 28px 0; text-align: center;">
              <a href="{{order_url}}" style="background-color: #16a34a; color: #ffffff; padding: 13px 28px; text-decoration: none; border-radius: 8px; display: inline-block; font-weight: 600; font-size: 14px;">
                View order details
              </a>
            </div>
            {{/if}}
            <p style="color: #a1a1aa; font-size: 13px; line-height: 1.6; margin: 24px 0 0 0; border-top: 1px solid #f4f4f5; padding-top: 16px;">
              Please process this order as soon as possible from your partner dashboard.<br/>
              &copy; {{current_year}} {{store_name}}
            </p>
          </div>
        </div>
      </div>
    `,
    variables: {
      partner_name: "Partner's name",
      store_name: "Store name",
      order_display_id: "Order display ID",
      customer_name: "Customer's full name",
      customer_email: "Customer's email",
      order_total: "Formatted total amount",
      item_count: "Number of items",
      payment_status: "Payment status (paid, pending, etc.)",
      items: "Array of { title, variant_title, quantity, price, thumbnail }",
      order_url: "URL to order in partner dashboard (optional)",
      current_year: "Current year",
    },
    template_type: "partner_order_placed",
    is_active: true
  },
  {
    name: "Partner Order Fulfilled",
    template_key: "partner-order-fulfilled",
    from: "updates@updates.jaalyantra.com",
    subject: "Order #{{order_display_id}} has been fulfilled",
    html_content: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f4f4f5;">
        <div style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.08);">
          <div style="background-color: #0369a1; padding: 24px 32px;">
            <p style="color: rgba(255,255,255,0.85); font-size: 12px; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 4px 0;">{{store_name}}</p>
            <h1 style="color: #ffffff; font-size: 22px; margin: 0; font-weight: 600;">Order fulfilled</h1>
          </div>
          <div style="padding: 28px 32px;">
            <p style="color: #18181b; font-size: 15px; margin: 0 0 8px 0;">Hi {{admin_first_name}},</p>
            <p style="color: #52525b; font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">
              Order <strong>#{{order_display_id}}</strong> for <strong>{{customer_name}}</strong> has been fulfilled and is on its way.
            </p>
            {{#if tracking_number}}
            <div style="margin: 0 0 24px 0; padding: 18px 20px; background-color: #f0f9ff; border-radius: 10px; border: 1px solid #bae6fd;">
              <p style="color: #0c4a6e; font-size: 14px; margin: 0 0 6px 0;"><strong>Tracking:</strong> {{tracking_number}}</p>
              <p style="color: #0c4a6e; font-size: 14px; margin: 0 0 6px 0;"><strong>Carrier:</strong> {{carrier_name}}</p>
              {{#if tracking_url}}
              <a href="{{tracking_url}}" style="color: #0369a1; font-size: 14px; font-weight: 600; text-decoration: underline;">Track your shipment →</a>
              {{/if}}
            </div>
            {{/if}}
            {{#if items}}
            <h4 style="color: #71717a; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 12px 0;">Items shipped</h4>
            <table role="presentation" width="100%" style="border-collapse: collapse; margin-bottom: 20px;">
              {{#each items}}
              <tr>
                <td width="60" valign="top" style="padding: 12px 0; border-bottom: 1px solid #f4f4f5;">
                  {{#if thumbnail}}
                  <img src="{{thumbnail}}" width="48" height="48" alt="" style="width: 48px; height: 48px; border-radius: 8px; object-fit: cover; display: block; border: 1px solid #e4e4e7;" />
                  {{else}}
                  <div style="width: 48px; height: 48px; border-radius: 8px; background-color: #f4f4f5; border: 1px solid #e4e4e7;"></div>
                  {{/if}}
                </td>
                <td valign="top" style="padding: 12px 0 12px 12px; border-bottom: 1px solid #f4f4f5;">
                  <div style="color: #18181b; font-size: 14px; font-weight: 600; line-height: 1.3;">{{title}}</div>
                  {{#if variant_title}}<div style="color: #a1a1aa; font-size: 12px; margin-top: 2px;">{{variant_title}}</div>{{/if}}
                  <div style="color: #a1a1aa; font-size: 12px; margin-top: 2px;">Qty {{quantity}}</div>
                </td>
                <td valign="top" align="right" style="padding: 12px 0; border-bottom: 1px solid #f4f4f5; color: #18181b; font-size: 14px; font-weight: 600; white-space: nowrap;">{{price}}</td>
              </tr>
              {{/each}}
            </table>
            {{/if}}
            <div style="margin: 0 0 24px 0; padding: 18px 20px; background-color: #fafafa; border-radius: 10px; border: 1px solid #e4e4e7;">
              <h4 style="color: #71717a; margin: 0 0 8px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em;">Shipping address</h4>
              <p style="color: #3f3f46; font-size: 14px; line-height: 1.6; margin: 0;">
                {{shipping_address_line1}}<br/>
                {{#if shipping_address_line2}}{{shipping_address_line2}}<br/>{{/if}}
                {{shipping_city}}, {{shipping_postal_code}}<br/>
                {{shipping_country}}
              </p>
            </div>
            <p style="color: #a1a1aa; font-size: 13px; line-height: 1.6; margin: 0; border-top: 1px solid #f4f4f5; padding-top: 16px;">
              If you have questions about this order, reach {{store_name}} by replying to this email.<br/>
              &copy; {{current_year}} {{store_name}}
            </p>
          </div>
        </div>
      </div>
    `,
    variables: {
      admin_first_name: "Partner admin first name",
      customer_name: "Customer's name",
      order_display_id: "Order display ID",
      store_name: "Partner store name",
      items: "Array of { title, variant_title, quantity, price, thumbnail }",
      tracking_number: "Shipment tracking number (optional)",
      carrier_name: "Shipping carrier name (optional)",
      tracking_url: "Tracking URL (optional)",
      shipping_address_line1: "Address line 1",
      shipping_address_line2: "Address line 2 (optional)",
      shipping_city: "City",
      shipping_postal_code: "Postal code",
      shipping_country: "Country",
      current_year: "Current year",
    },
    template_type: "partner_order_fulfilled",
    is_active: true
  },
  {
    name: "Partner Order Cancelled",
    template_key: "partner-order-cancelled",
    from: "updates@updates.jaalyantra.com",
    subject: "Order #{{order_display_id}} has been cancelled",
    html_content: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f4f4f5;">
        <div style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.08);">
          <div style="background-color: #dc2626; padding: 24px 32px;">
            <p style="color: rgba(255,255,255,0.85); font-size: 12px; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 4px 0;">{{store_name}}</p>
            <h1 style="color: #ffffff; font-size: 22px; margin: 0; font-weight: 600;">Order cancelled</h1>
          </div>
          <div style="padding: 28px 32px;">
            <p style="color: #18181b; font-size: 15px; margin: 0 0 8px 0;">Hi {{admin_first_name}},</p>
            <p style="color: #52525b; font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">
              Order <strong>#{{order_display_id}}</strong> for <strong>{{customer_name}}</strong> has been cancelled.
            </p>
            {{#if cancellation_reason}}
            <div style="margin: 0 0 20px 0; padding: 16px 20px; background-color: #fef2f2; border-radius: 10px; border: 1px solid #fecaca;">
              <p style="color: #991b1b; font-size: 14px; margin: 0;"><strong>Reason:</strong> {{cancellation_reason}}</p>
            </div>
            {{/if}}
            <div style="margin: 0 0 20px 0; padding: 16px 20px; background-color: #f0fdf4; border-radius: 10px; border: 1px solid #bbf7d0;">
              <p style="color: #15803d; font-size: 14px; margin: 0;">
                {{#if refund_amount}}<strong>Refund:</strong> {{refund_amount}} will be returned to the original payment method within 5-10 business days.{{else}}If the customer was charged, a refund will be processed automatically.{{/if}}
              </p>
            </div>
            <p style="color: #a1a1aa; font-size: 13px; line-height: 1.6; margin: 0; border-top: 1px solid #f4f4f5; padding-top: 16px;">
              If you have questions, reply to this email or contact our support team.<br/>
              &copy; {{current_year}} {{store_name}}
            </p>
          </div>
        </div>
      </div>
    `,
    variables: {
      admin_first_name: "Partner admin first name",
      customer_name: "Customer's name",
      order_display_id: "Order display ID",
      store_name: "Partner store name",
      cancellation_reason: "Reason for cancellation (optional)",
      refund_amount: "Formatted refund amount (optional)",
      current_year: "Current year",
    },
    template_type: "partner_order_cancelled",
    is_active: true
  },
  // ── Partner Notifications ──────────────────────────────────────────
  {
    name: "Partner Verified",
    template_key: "partner-verified",
    from: "updates@updates.jaalyantra.com",
    subject: "Congratulations! Your partner account is verified",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <div style="text-align: center; margin-bottom: 24px;">
            <div style="display: inline-block; background-color: #dcfce7; border-radius: 50%; padding: 16px; margin-bottom: 16px;">
              <span style="font-size: 32px;">✓</span>
            </div>
            <h1 style="color: #16a34a; font-size: 24px; margin: 0;">You're Verified!</h1>
          </div>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{partner_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            Your partner account has been verified. You now have full access to all partner features including:
          </p>
          <ul style="color: #666666; font-size: 14px; line-height: 2; padding-left: 20px; margin-bottom: 24px;">
            <li>Creating and managing products</li>
            <li>Receiving and fulfilling orders</li>
            <li>Setting up your own storefront</li>
            <li>Accessing design assignments</li>
            <li>Managing shipping and payments</li>
          </ul>
          {{#if dashboard_url}}
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{dashboard_url}}" style="background-color: #16a34a; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
              Go to Dashboard
            </a>
          </div>
          {{/if}}
        </div>
      </div>
    `,
    variables: {
      partner_name: "Partner's name",
      dashboard_url: "URL to partner dashboard (optional)",
    },
    template_type: "partner_verified",
    is_active: true
  },
  {
    name: "Partner Task Assigned",
    template_key: "partner-task-assigned",
    from: "updates@updates.jaalyantra.com",
    subject: "New task assigned: {{task_title}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #333333; font-size: 24px; margin-bottom: 20px;">New Task Assigned</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{partner_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            A new task has been assigned to you.
          </p>
          <div style="margin: 20px 0; padding: 20px; background-color: #fffbeb; border-radius: 6px; border-left: 4px solid #f59e0b;">
            <h3 style="color: #92400e; font-size: 18px; margin: 0 0 8px 0;">{{task_title}}</h3>
            {{#if task_description}}<p style="color: #666666; font-size: 14px; margin: 4px 0;">{{task_description}}</p>{{/if}}
            <p style="color: #666666; font-size: 14px; margin: 8px 0 0 0;">
              <strong>Priority:</strong> {{task_priority}} &nbsp;|&nbsp; <strong>Status:</strong> {{task_status}}
            </p>
          </div>
          {{#if task_url}}
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{task_url}}" style="background-color: #f59e0b; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
              View Task
            </a>
          </div>
          {{/if}}
        </div>
      </div>
    `,
    variables: {
      partner_name: "Partner's name",
      task_title: "Task title",
      task_description: "Task description (optional)",
      task_priority: "Priority (low, medium, high, urgent)",
      task_status: "Task status",
      task_url: "URL to task in dashboard (optional)",
    },
    template_type: "partner_task_assigned",
    is_active: true
  },
  {
    name: "Inventory Order Assigned",
    template_key: "inventory-order-assigned",
    from: "updates@updates.jaalyantra.com",
    subject: "Inventory order assigned: {{order_number}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #7c3aed; font-size: 24px; margin-bottom: 20px;">Inventory Order Assigned</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{partner_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            A new inventory order has been assigned to you for processing.
          </p>
          <div style="margin: 20px 0; padding: 20px; background-color: #f5f3ff; border-radius: 6px; border-left: 4px solid #7c3aed;">
            <h3 style="color: #5b21b6; font-size: 18px; margin: 0 0 8px 0;">Order #{{order_number}}</h3>
            <p style="color: #666666; font-size: 14px; margin: 4px 0;"><strong>Status:</strong> {{order_status}}</p>
            {{#if item_count}}<p style="color: #666666; font-size: 14px; margin: 4px 0;"><strong>Items:</strong> {{item_count}} line(s)</p>{{/if}}
          </div>
          {{#if order_url}}
          <div style="margin: 30px 0; text-align: center;">
            <a href="{{order_url}}" style="background-color: #7c3aed; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
              View Inventory Order
            </a>
          </div>
          {{/if}}
          <p style="color: #999999; font-size: 14px; margin-top: 20px;">
            Please review and accept this order from your partner dashboard.
          </p>
        </div>
      </div>
    `,
    variables: {
      partner_name: "Partner's name",
      order_number: "Inventory order number",
      order_status: "Order status",
      item_count: "Number of line items (optional)",
      order_url: "URL to order in dashboard (optional)",
    },
    template_type: "inventory_order_assigned",
    is_active: true
  },
  {
    name: "Refund Processed",
    template_key: "refund-processed",
    from: "updates@updates.jaalyantra.com",
    subject: "Refund processed for order #{{order_display_id}}",
    html_content: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
        <div style="background-color: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <h1 style="color: #333333; font-size: 24px; margin-bottom: 20px;">Refund Processed</h1>
          <p style="color: #333333; font-size: 16px; margin-bottom: 15px;">Hi {{customer_name}},</p>
          <p style="color: #666666; font-size: 16px; line-height: 1.5; margin-bottom: 20px;">
            A refund has been processed for your order <strong>#{{order_display_id}}</strong>.
          </p>
          <div style="margin: 20px 0; padding: 20px; background-color: #f0fdf4; border-radius: 6px; border: 1px solid #bbf7d0;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr><td style="padding: 6px 0; color: #666; font-size: 14px;"><strong>Refund Amount:</strong></td><td style="padding: 6px 0; font-size: 18px; font-weight: 600; color: #16a34a;">{{refund_amount}}</td></tr>
              <tr><td style="padding: 6px 0; color: #666; font-size: 14px;"><strong>Payment Method:</strong></td><td style="padding: 6px 0; font-size: 14px;">{{payment_method}}</td></tr>
              {{#if refund_reason}}<tr><td style="padding: 6px 0; color: #666; font-size: 14px;"><strong>Reason:</strong></td><td style="padding: 6px 0; font-size: 14px;">{{refund_reason}}</td></tr>{{/if}}
            </table>
          </div>
          <p style="color: #666666; font-size: 14px; line-height: 1.5; margin-top: 20px;">
            The refund should appear in your account within 5-10 business days depending on your bank or payment provider.
          </p>
          <p style="color: #999999; font-size: 14px; margin-top: 20px;">
            If you have any questions, please don't hesitate to contact us.
          </p>
        </div>
      </div>
    `,
    variables: {
      customer_name: "Customer's name",
      order_display_id: "Order display ID",
      refund_amount: "Formatted refund amount",
      payment_method: "Payment method used",
      refund_reason: "Reason for refund (optional)",
    },
    template_type: "refund_processed",
    is_active: true
  },
  {
    // #2645: the buyer-facing refund email (automatic on payment.refunded, and
    // POST /admin/orders/:id/refund-email with an admin note). House style of
    // the live order-placed template. The HTML is also at
    // src/scripts/templates/order-refunded.html for creating the live row.
    name: "Order Refunded",
    template_key: "order-refunded",
    from: ORDER_REFUNDED_FROM,
    subject: ORDER_REFUNDED_SUBJECT,
    html_content: ORDER_REFUNDED_HTML,
    variables: ORDER_REFUNDED_VARIABLES,
    template_type: "transactional",
    is_active: true
  },
  {
    // #5022: the buyer-facing "we've taken a credit off your order" email, sent
    // by POST /admin/orders/:id/apply-credit (MCP apply_order_credit). House
    // style of the order-refunded template.
    name: "Order Credit Applied",
    template_key: "order-credit-applied",
    from: ORDER_CREDIT_APPLIED_FROM,
    subject: ORDER_CREDIT_APPLIED_SUBJECT,
    html_content: ORDER_CREDIT_APPLIED_HTML,
    variables: ORDER_CREDIT_APPLIED_VARIABLES,
    template_type: "transactional",
    is_active: true
  },
  {
    // Scoped store credit (2026-12-23): "you have ₹X to spend at <store>".
    // Sent by POST /admin/store-credits and POST /partners/store-credits
    // (MCP give_store_credit).
    name: "Store Credit Given",
    template_key: STORE_CREDIT_GIVEN_TEMPLATE,
    from: STORE_CREDIT_GIVEN_FROM,
    subject: STORE_CREDIT_GIVEN_SUBJECT,
    html_content: STORE_CREDIT_GIVEN_HTML,
    variables: STORE_CREDIT_GIVEN_VARIABLES,
    template_type: "transactional",
    is_active: true
  },

  // =========================================================================
  // MEDUSA-STYLED TEMPLATES — Using Medusa UI design tokens:
  //   bg-base: #FFFFFF       bg-subtle: #FAFAFA      bg-highlight: #EFF6FF
  //   fg-base: #18181B       fg-subtle: #52525B      fg-muted: #71717A
  //   fg-interactive: #3B82F6  fg-error: #E11D48     fg-on-color: #FFFFFF
  //   border-base: #E4E4E7   border-strong: #D4D4D8
  //   button-inverted: #27272A  success: #059669
  // =========================================================================

  // =========================================================================
  // ORDER LIFECYCLE EVENTS
  // =========================================================================

  {
    name: "Order Canceled",
    template_key: "order-canceled",
    from: "updates@updates.jaalyantra.com",
    subject: "Order #{{order_display_id}} has been canceled",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;letter-spacing:-0.02em;">Jaal Yantra Textiles</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0 0;">Your order <strong style="color:#18181B;">#{{order_display_id}}</strong> has been canceled.</p>
    {{#if cancel_reason}}<p style="color:#52525B;font-size:14px;margin:12px 0 0;"><strong>Reason:</strong> {{cancel_reason}}</p>{{/if}}
    <div style="margin:20px 0;padding:16px;background:#FEF2F2;border-radius:8px;border:1px solid #FECACA;">
      <p style="color:#E11D48;font-size:13px;margin:0;">If a payment was captured, a refund will be processed automatically. It may take 5–10 business days to appear.</p>
    </div>
    <p style="color:#71717A;font-size:13px;margin-top:16px;">If this was a mistake, please visit our store or contact us.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: {
      customer_first_name: "Customer's first name",
      order_display_id: "Order display ID",
      cancel_reason: "Cancellation reason (optional)",
      current_year: "Current year",
    },
    template_type: "order_canceled",
    is_active: true,
  },

  {
    name: "Order Completed",
    template_key: "order-completed",
    from: "updates@updates.jaalyantra.com",
    subject: "Your order #{{order_display_id}} is complete!",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;letter-spacing:-0.02em;">Order Complete</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">Thank you for shopping with us</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">Your order <strong style="color:#18181B;">#{{order_display_id}}</strong> has been completed. We hope you love your textiles!</p>
    <div style="text-align:center;margin:24px 0;">
      <a href="{{store_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;padding:10px 24px;border-radius:8px;font-weight:500;font-size:14px;">Shop Again</a>
    </div>
    <p style="color:#71717A;font-size:13px;">If you have any questions or need assistance, we're here to help.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: {
      customer_first_name: "Customer's first name",
      order_display_id: "Order display ID",
      store_url: "Store URL",
      current_year: "Current year",
    },
    template_type: "order_completed",
    is_active: true,
  },

  {
    name: "Return Requested",
    template_key: "order-return-requested",
    from: "updates@updates.jaalyantra.com",
    subject: "Return request received for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;letter-spacing:-0.02em;">Jaal Yantra Textiles</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">We've received your return request for order <strong style="color:#18181B;">#{{order_display_id}}</strong>.</p>
    <div style="margin:20px 0;padding:16px;background:#EFF6FF;border-radius:8px;border:1px solid #BFDBFE;">
      <p style="color:#3B82F6;font-size:13px;font-weight:500;margin:0 0 8px;">What happens next:</p>
      <ol style="color:#52525B;font-size:13px;line-height:1.8;margin:0;padding-left:18px;">
        <li>Our team reviews your request</li>
        <li>You'll receive return shipping instructions</li>
        <li>Refund processed after items are received</li>
      </ol>
    </div>
    {{#if return_reason}}<p style="color:#52525B;font-size:13px;"><strong>Reason:</strong> {{return_reason}}</p>{{/if}}
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", return_reason: "Return reason (optional)", current_year: "Current year" },
    template_type: "return_requested",
    is_active: true,
  },

  {
    name: "Return Received",
    template_key: "order-return-received",
    from: "updates@updates.jaalyantra.com",
    subject: "Return received for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Return Received</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">We've received your returned items for order <strong style="color:#18181B;">#{{order_display_id}}</strong>. Your refund is being processed.</p>
    <div style="margin:20px 0;padding:16px;background:#F0FDF4;border-radius:8px;border:1px solid #BBF7D0;">
      <p style="color:#059669;font-size:13px;margin:0;">Refund should appear in your account within 5–10 business days.</p>
    </div>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", current_year: "Current year" },
    template_type: "return_received",
    is_active: true,
  },

  {
    name: "Claim Created",
    template_key: "order-claim-created",
    from: "updates@updates.jaalyantra.com",
    subject: "Claim created for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Jaal Yantra Textiles</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">A claim has been created for your order <strong style="color:#18181B;">#{{order_display_id}}</strong>. Our team is reviewing it and will follow up shortly.</p>
    {{#if claim_reason}}<p style="color:#52525B;font-size:13px;margin:12px 0;"><strong>Reason:</strong> {{claim_reason}}</p>{{/if}}
    <p style="color:#71717A;font-size:13px;margin-top:16px;">We take quality seriously and will resolve this quickly.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", claim_reason: "Claim reason (optional)", current_year: "Current year" },
    template_type: "claim_created",
    is_active: true,
  },

  {
    name: "Exchange Created",
    template_key: "order-exchange-created",
    from: "updates@updates.jaalyantra.com",
    subject: "Exchange initiated for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Exchange Initiated</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">An exchange has been initiated for order <strong style="color:#18181B;">#{{order_display_id}}</strong>.</p>
    <div style="margin:20px 0;padding:16px;background:#EFF6FF;border-radius:8px;border:1px solid #BFDBFE;">
      <p style="color:#3B82F6;font-size:13px;margin:0;">We'll send return shipping instructions. Once we receive the originals, the replacement ships to you.</p>
    </div>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", current_year: "Current year" },
    template_type: "exchange_created",
    is_active: true,
  },

  {
    name: "Order Transfer Requested",
    template_key: "order-transfer-requested",
    from: "updates@updates.jaalyantra.com",
    subject: "Order #{{order_display_id}} transfer request",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Jaal Yantra Textiles</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">A transfer has been requested for order <strong style="color:#18181B;">#{{order_display_id}}</strong> to <strong>{{new_customer_email}}</strong>.</p>
    <div style="margin:20px 0;padding:16px;background:#FEF2F2;border-radius:8px;border:1px solid #FECACA;">
      <p style="color:#E11D48;font-size:13px;margin:0;">If you did not request this, contact support immediately.</p>
    </div>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", new_customer_email: "New customer email", current_year: "Current year" },
    template_type: "order_transfer_requested",
    is_active: true,
  },

  {
    name: "Fulfillment Created",
    template_key: "order-fulfillment-created",
    from: "updates@updates.jaalyantra.com",
    subject: "Your order #{{order_display_id}} is being prepared",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Order Being Prepared</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">Your textiles are being packed with care</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">We've started preparing your order <strong style="color:#18181B;">#{{order_display_id}}</strong> for shipment.</p>
    <p style="color:#71717A;font-size:13px;">You'll receive tracking details once your package is on its way.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", current_year: "Current year" },
    template_type: "fulfillment_created",
    is_active: true,
  },

  // =========================================================================
  // PAYMENT EVENTS
  // =========================================================================

  {
    name: "Payment Captured",
    template_key: "payment-captured",
    from: "updates@updates.jaalyantra.com",
    subject: "Payment received for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Payment Confirmed</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">Payment received for order <strong style="color:#18181B;">#{{order_display_id}}</strong>.</p>
    <div style="margin:20px 0;padding:16px;background:#F0FDF4;border-radius:8px;border:1px solid #BBF7D0;">
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="padding:4px 0;color:#52525B;font-size:13px;"><strong>Amount:</strong></td><td style="padding:4px 0;font-size:16px;font-weight:600;color:#059669;">{{payment_amount}}</td></tr>
        {{#if payment_method}}<tr><td style="padding:4px 0;color:#52525B;font-size:13px;"><strong>Method:</strong></td><td style="padding:4px 0;font-size:13px;color:#52525B;">{{payment_method}}</td></tr>{{/if}}
      </table>
    </div>
    <p style="color:#71717A;font-size:13px;">Your order is now being processed.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", payment_amount: "Formatted payment amount", payment_method: "Payment method (optional)", current_year: "Current year" },
    template_type: "payment_captured",
    is_active: true,
  },

  // =========================================================================
  // INVITE & USER EVENTS
  // =========================================================================

  {
    name: "Admin Invite",
    template_key: "invite-created",
    from: "updates@updates.jaalyantra.com",
    subject: "You're invited to join Jaal Yantra Textiles",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">You're Invited</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">Join the Jaal Yantra Textiles team</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:0 0 16px;">You've been invited to join the Jaal Yantra Textiles admin panel. Click below to accept and set up your account.</p>
    <div style="text-align:center;margin:24px 0;">
      <a href="{{invite_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;padding:10px 24px;border-radius:8px;font-weight:500;font-size:14px;">Accept Invitation</a>
    </div>
    <p style="color:#A1A1AA;font-size:12px;margin-top:16px;">This invitation expires in 7 days. If unexpected, ignore this email.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { invite_url: "Invitation acceptance URL", current_year: "Current year" },
    template_type: "invite_created",
    is_active: true,
  },

  // =========================================================================
  // ORDER EDIT EVENTS
  // =========================================================================

  {
    name: "Order Edit Requested",
    template_key: "order-edit-requested",
    from: "updates@updates.jaalyantra.com",
    subject: "Edit requested for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Jaal Yantra Textiles</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">An edit has been requested for order <strong style="color:#18181B;">#{{order_display_id}}</strong>. Please review and confirm or decline.</p>
    {{#if edit_description}}<div style="margin:16px 0;padding:12px 16px;background:#FFFBEB;border-radius:8px;border:1px solid #FDE68A;"><p style="color:#92400E;font-size:13px;margin:0;"><strong>Changes:</strong> {{edit_description}}</p></div>{{/if}}
    <div style="text-align:center;margin:24px 0;">
      <a href="{{confirm_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:500;font-size:14px;margin-right:8px;">Confirm</a>
      <a href="{{decline_url}}" style="display:inline-block;background:#FFFFFF;color:#E11D48;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:500;font-size:14px;border:1px solid #E4E4E7;">Decline</a>
    </div>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", edit_description: "Description of changes (optional)", confirm_url: "URL to confirm the edit", decline_url: "URL to decline the edit", current_year: "Current year" },
    template_type: "order_edit_requested",
    is_active: true,
  },

  {
    name: "Design Order Changed",
    template_key: "design-order-changed",
    from: "updates@updates.jaalyantra.com",
    subject: "A change to the designs on your order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">A change to your order</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">{{headline}}</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;">
      <tr><th align="left" style="color:#71717A;font-size:12px;font-weight:500;padding:8px 0;border-bottom:1px solid #E4E4E7;">Item</th><th align="left" style="color:#71717A;font-size:12px;font-weight:500;padding:8px 0;border-bottom:1px solid #E4E4E7;">Design</th><th align="left" style="color:#71717A;font-size:12px;font-weight:500;padding:8px 0;border-bottom:1px solid #E4E4E7;">Where it is</th></tr>
      {{#each lines}}
      <tr>
        <td style="color:#18181B;font-size:13px;padding:10px 0;border-bottom:1px solid #F4F4F5;">{{item_title}}</td>
        <td style="color:#52525B;font-size:13px;padding:10px 0;border-bottom:1px solid #F4F4F5;">{{#if new_design_name}}{{#if previous_design_name}}{{previous_design_name}} &rarr; {{/if}}{{new_design_name}}{{else}}No longer includes {{previous_design_name}}{{/if}}</td>
        <td style="color:#52525B;font-size:13px;padding:10px 0;border-bottom:1px solid #F4F4F5;">{{production_label}}</td>
      </tr>
      {{/each}}
    </table>
    {{#if any_not_started}}<p style="color:#71717A;font-size:13px;margin-top:16px;">Where a piece had not been started yet, it will be made to the new design from the outset.</p>{{/if}}
    <p style="color:#71717A;font-size:13px;margin-top:16px;">Your order number is unchanged: <strong style="color:#18181B;">#{{order_display_id}}</strong>. Reply to this email if any of this is not what you expected.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", headline: "The one sentence the email leads with", lines: "The changed lines (item_title, previous_design_name, new_design_name, production_label)", all_in_hand: "True when every changed garment is made or being made", any_not_started: "True when a changed garment has no production behind it", current_year: "Current year" },
    template_type: "design_order_changed",
    is_active: true,
  },

  {
    name: "Order Edit Confirmed",
    template_key: "order-edit-confirmed",
    from: "updates@updates.jaalyantra.com",
    subject: "Order edit confirmed for #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Edit Confirmed</h1>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">The edit to order <strong style="color:#18181B;">#{{order_display_id}}</strong> has been confirmed and applied.</p>
    {{#if difference_due}}<div style="margin:16px 0;padding:12px 16px;background:#EFF6FF;border-radius:8px;border:1px solid #BFDBFE;"><p style="color:#3B82F6;font-size:13px;margin:0;"><strong>Additional amount:</strong> {{difference_due}}</p></div>{{/if}}
    <p style="color:#71717A;font-size:13px;margin-top:16px;">Your updated order is now being processed.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", difference_due: "Additional amount due (optional)", current_year: "Current year" },
    template_type: "order_edit_confirmed",
    is_active: true,
  },

  {
    name: "Order Invoice",
    template_key: "order-invoice",
    from: "updates@updates.jaalyantra.com",
    subject: "Invoice for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Invoice</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">Order #{{order_display_id}}</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0 20px;">Here is the invoice for your order, with everything on it as it stands today.</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <tr style="border-bottom:1px solid #E4E4E7;">
        <th style="text-align:left;padding:8px 0;color:#71717A;font-weight:500;">Item</th>
        <th style="text-align:center;padding:8px 0;color:#71717A;font-weight:500;">Qty</th>
        <th style="text-align:right;padding:8px 0;color:#71717A;font-weight:500;">Price</th>
        <th style="text-align:right;padding:8px 0;color:#71717A;font-weight:500;">Total</th>
      </tr>
      {{#each lines}}
      <tr style="border-bottom:1px solid #F4F4F5;">
        <td style="padding:10px 0;color:#18181B;">{{title}}{{#if variant}}<br><span style="color:#71717A;font-size:12px;">{{variant}}</span>{{/if}}{{#if note}}<br><span style="color:#3B82F6;font-size:12px;">{{note}}</span>{{/if}}</td>
        <td style="padding:10px 0;text-align:center;color:#18181B;">{{quantity}}</td>
        <td style="padding:10px 0;text-align:right;color:#52525B;">{{unit_price}}</td>
        <td style="padding:10px 0;text-align:right;color:#18181B;">{{line_total}}</td>
      </tr>
      {{/each}}
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:16px;">
      <tr><td style="padding:4px 0;color:#71717A;">Items</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{subtotal}}</td></tr>
      <tr><td style="padding:4px 0;color:#71717A;">Shipping</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{shipping}}</td></tr>
      {{#if credits}}<tr><td style="padding:4px 0;color:#71717A;">Credits and discounts</td><td style="padding:4px 0;text-align:right;color:#16A34A;">{{credits}}</td></tr>{{/if}}
      <tr><td style="padding:6px 0;color:#18181B;font-weight:600;">Order total</td><td style="padding:6px 0;text-align:right;color:#18181B;font-weight:600;">{{order_total}}</td></tr>
      <tr><td style="padding:4px 0;color:#71717A;">Paid</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{paid}}</td></tr>
    </table>
    {{#if balance_due}}
    <div style="margin:24px 0 8px;padding:16px;background:#F4F4F5;border-radius:8px;text-align:center;">
      <p style="color:#52525B;font-size:13px;margin:0;">Balance due</p>
      <p style="color:#18181B;font-size:22px;font-weight:600;margin:6px 0 14px;">{{balance_due}}</p>
      {{#if pay_url}}<a href="{{pay_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:500;padding:12px 28px;border-radius:8px;">Pay the balance</a>{{/if}}
    </div>
    {{else}}
    <p style="color:#16A34A;font-size:14px;margin:24px 0 0;">This order is fully paid. Thank you.</p>
    {{/if}}
    <p style="color:#71717A;font-size:13px;margin-top:20px;">Questions about anything on this invoice? Just reply to this email.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", lines: "Invoice lines (title, variant, quantity, unit_price, line_total, note)", subtotal: "Items total", shipping: "Shipping total", order_total: "Order total", credits: "Credits and discounts, e.g. −A$30.00 (empty when none)", paid: "Amount paid, net of refunds", balance_due: "Balance still owed (empty when fully paid)", pay_url: "Link to pay the balance", current_year: "Current year" },
    template_type: "order_invoice",
    is_active: true,
  },

  // #2532 — the GST tax invoice, sent on its own with the PDF attached.
  {
    name: "Order Tax Invoice",
    template_key: "order-tax-invoice",
    from: "updates@updates.jaalyantra.com",
    subject: "Tax invoice {{invoice_number}} for order #{{order_display_id}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Tax invoice</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">{{invoice_number}} &middot; Order #{{order_display_id}}</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0 20px;">Thank you for your order. Your GST tax invoice is attached to this email as a PDF.</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <tr><td style="padding:4px 0;color:#71717A;">Invoice number</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{invoice_number}}</td></tr>
      <tr><td style="padding:4px 0;color:#71717A;">Invoice date</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{invoice_date}}</td></tr>
      <tr><td style="padding:4px 0;color:#71717A;">Taxable value</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{taxable}}</td></tr>
      <tr><td style="padding:4px 0;color:#71717A;">GST</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{tax}}</td></tr>
      <tr><td style="padding:6px 0;color:#18181B;font-weight:600;">Invoice total</td><td style="padding:6px 0;text-align:right;color:#18181B;font-weight:600;">{{grand_total}}</td></tr>
      <tr><td style="padding:4px 0;color:#71717A;">Paid</td><td style="padding:4px 0;text-align:right;color:#18181B;">{{paid}}</td></tr>
    </table>
    {{#if balance_due}}
    <p style="color:#18181B;font-size:14px;margin:20px 0 0;">Balance due: <strong>{{balance_due}}</strong></p>
    {{else}}
    <p style="color:#16A34A;font-size:14px;margin:20px 0 0;">This invoice is fully paid. Thank you.</p>
    {{/if}}
    <p style="color:#71717A;font-size:13px;margin-top:20px;">Questions about this invoice? Just reply to this email.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", invoice_number: "GST invoice number", invoice_date: "Invoice date", taxable: "Taxable value", tax: "GST total", grand_total: "Invoice total", paid: "Amount paid", balance_due: "Balance still owed (empty when fully paid)", current_year: "Current year" },
    template_type: "order_tax_invoice",
    is_active: true,
  },

  // =========================================================================
  // DELIVERY & PARTNER EVENTS
  // =========================================================================

  {
    name: "Delivery Confirmed",
    template_key: "delivery-created",
    from: "updates@updates.jaalyantra.com",
    subject: "Your order #{{order_display_id}} has been delivered",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Delivered</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">Your textiles have arrived</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">Your order <strong style="color:#18181B;">#{{order_display_id}}</strong> has been delivered. We hope you love your new textiles!</p>
    <div style="text-align:center;margin:24px 0;">
      <a href="{{store_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;padding:10px 24px;border-radius:8px;font-weight:500;font-size:14px;">Shop More</a>
    </div>
    <p style="color:#71717A;font-size:13px;">Not happy? Contact us within 7 days for a return or exchange.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", order_display_id: "Order display ID", store_url: "Store URL", current_year: "Current year" },
    template_type: "delivery_created",
    is_active: true,
  },

  {
    name: "Partner Admin Added",
    template_key: "partner-admin-added",
    from: "updates@updates.jaalyantra.com",
    subject: "You've been added as an admin for {{partner_name}}",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Jaal Yantra Textiles</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">Partner Portal</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{admin_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">You've been added as an administrator for <strong style="color:#18181B;">{{partner_name}}</strong>.</p>
    <div style="text-align:center;margin:24px 0;">
      <a href="{{login_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;padding:10px 24px;border-radius:8px;font-weight:500;font-size:14px;">Access Partner Portal</a>
    </div>
    <p style="color:#71717A;font-size:13px;">You can now manage orders, products, and settings for {{partner_name}}.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
  </div>
</div></body></html>`,
    variables: { admin_name: "New admin's name", partner_name: "Partner organization name", login_url: "Partner portal login URL", current_year: "Current year" },
    template_type: "partner_admin_added",
    is_active: true,
  },

  // =========================================================================
  // CART EVENTS
  // =========================================================================

  {
    name: "Abandoned Cart Reminder",
    template_key: "cart-abandoned",
    from: "updates@updates.jaalyantra.com",
    subject: "You left something beautiful behind",
    html_content: `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAFAFA;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:12px;overflow:hidden;margin-top:24px;margin-bottom:24px;">
  <div style="background:#27272A;padding:32px;text-align:center;">
    <h1 style="color:#FFFFFF;font-size:20px;font-weight:600;margin:0;">Your cart is waiting</h1>
    <p style="color:#A1A1AA;font-size:13px;margin:6px 0 0;">You left some beautiful textiles behind</p>
  </div>
  <div style="padding:32px;">
    <p style="color:#18181B;font-size:16px;font-weight:500;margin:0;">Hi {{customer_first_name}},</p>
    <p style="color:#52525B;font-size:14px;line-height:1.6;margin:12px 0;">We noticed you left some items in your cart. They're still available — but they might not be for long.</p>
    <div style="text-align:center;margin:24px 0;">
      <a href="{{cart_url}}" style="display:inline-block;background:#27272A;color:#FFFFFF;text-decoration:none;padding:10px 24px;border-radius:8px;font-weight:500;font-size:14px;">Complete Your Order</a>
    </div>
    <p style="color:#71717A;font-size:13px;">Need help choosing? Our team is always here.</p>
  </div>
  <div style="background:#FAFAFA;padding:20px 32px;text-align:center;border-top:1px solid #E4E4E7;">
    <p style="color:#71717A;font-size:11px;margin:0;">&copy; {{current_year}} Jaal Yantra Textiles</p>
    <p style="color:#A1A1AA;font-size:10px;margin:4px 0 0;"><a href="{{unsubscribe_url}}" style="color:#A1A1AA;">Unsubscribe</a></p>
  </div>
</div></body></html>`,
    variables: { customer_first_name: "Customer's first name", cart_url: "Cart recovery URL", unsubscribe_url: "Unsubscribe URL", current_year: "Current year" },
    template_type: "cart_abandoned",
    is_active: true,
  },

  // =========================================================================
  // STOREFRONT
  // =========================================================================

  {
    name: "Production Story (shopper asked)",
    template_key: "production-story",
    from: "updates@updates.jaalyantra.com",
    subject: "How {{title}} was made",
    html_content: `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="color-scheme" content="light">
<title>How {{title}} was made</title>
</head>
<body style="margin:0;padding:0;background:#F4EFE8;-webkit-font-smoothing:antialiased;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Every step, every pair of hands, everything that went into {{title}}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4EFE8;">
<tr><td align="center" style="padding:32px 16px;">

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">

    <!-- Wordmark -->
    <tr><td align="center" style="padding:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:13px;letter-spacing:4px;text-transform:uppercase;color:#7A6F66;">
      Jaal Yantra Textiles
    </td></tr>

    <!-- Card -->
    <tr><td style="background:#FFFFFF;border:1px solid #E6DED3;border-radius:16px;overflow:hidden;">

      <!-- Hero -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="background:#1F1B17;padding:44px 40px 40px;">
          <p style="margin:0 0 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#C9B79C;">The making story</p>
          <h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.25;font-weight:normal;color:#FFFFFF;">How {{title}} was made</h1>
          <p style="margin:16px 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#BDB3A8;">You asked to see the whole journey behind this piece. Here it is, step by step, with the people and materials that shaped it.</p>
        </td></tr>
      </table>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="padding:36px 40px 8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">

          {{#if steps.length}}
          <!-- Timeline -->
          <p style="margin:0 0 18px;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#9A8B7A;">Every step</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            {{#each steps}}
            <tr>
              <td width="22" valign="top" style="padding:0;{{#unless @last}}background-image:linear-gradient(#E6DED3,#E6DED3);background-repeat:no-repeat;background-size:2px 100%;background-position:5px 0;{{/unless}}">
                <div style="width:12px;height:12px;border-radius:12px;background:{{#if @last}}#2B3A67{{else}}#C9B79C{{/if}};margin-top:4px;"></div>
              </td>
              <td valign="top" style="padding:0 0 {{#if @last}}0{{else}}20px{{/if}} 10px;">
                <p style="margin:0;font-size:15px;line-height:1.4;color:#1F1B17;font-weight:600;">{{label}}</p>
                {{#if date}}<p style="margin:2px 0 0;font-size:13px;color:#9A8B7A;">{{date}}</p>{{/if}}
              </td>
            </tr>
            {{/each}}
          </table>
          {{/if}}

          {{#if makers.length}}
          <!-- Makers -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:32px;border-top:1px solid #EFE8DE;">
            <tr><td style="padding-top:24px;">
              <p style="margin:0 0 10px;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#9A8B7A;">Made with</p>
              <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:1.5;color:#1F1B17;">{{#each makers}}{{this}}{{#unless @last}} &middot; {{/unless}}{{/each}}</p>
            </td></tr>
          </table>
          {{/if}}

          {{#if people.length}}
          <!-- People -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
            <tr><td>
              <p style="margin:0 0 10px;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#9A8B7A;">The hands behind it</p>
              {{#each people}}<p style="margin:0 0 4px;font-size:15px;line-height:1.5;color:#3D352F;">{{this}}</p>{{/each}}
            </td></tr>
          </table>
          {{/if}}

          {{#if materials.length}}
          <!-- Materials -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;border-top:1px solid #EFE8DE;">
            <tr><td style="padding-top:24px;">
              <p style="margin:0 0 12px;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#9A8B7A;">Materials</p>
              {{#each materials}}<span style="display:inline-block;margin:0 6px 8px 0;padding:6px 14px;border-radius:999px;background:#F4EFE8;border:1px solid #E6DED3;font-size:13px;color:#3D352F;">{{this}}</span>{{/each}}
            </td></tr>
          </table>
          {{/if}}

          {{#if materials_consumed.length}}
          <!-- What went into it -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;">
            <tr><td>
              <p style="margin:0 0 10px;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#9A8B7A;">What went into it</p>
              {{#each materials_consumed}}<p style="margin:0 0 4px;font-size:14px;line-height:1.5;color:#3D352F;">{{this}}</p>{{/each}}
            </td></tr>
          </table>
          {{/if}}

          {{#if energy.length}}
          <!-- Energy and time -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;background:#F8F5F0;border-radius:12px;">
            <tr><td style="padding:20px 22px;">
              <p style="margin:0 0 10px;font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:#9A8B7A;">Energy and time</p>
              {{#each energy}}<p style="margin:0 0 4px;font-size:14px;line-height:1.5;color:#3D352F;">{{this}}</p>{{/each}}
            </td></tr>
          </table>
          {{/if}}

        </td></tr>

        {{#if product_url}}
        <!-- CTA -->
        <tr><td align="center" style="padding:32px 40px 40px;">
          <a href="{{product_url}}" style="display:inline-block;background:#1F1B17;color:#FFFFFF;text-decoration:none;padding:14px 32px;border-radius:999px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;letter-spacing:0.3px;">Back to {{title}}</a>
        </td></tr>
        {{else}}
        <tr><td style="padding:0 0 32px;"></td></tr>
        {{/if}}
      </table>

    </td></tr>

    <!-- Footer -->
    <tr><td align="center" style="padding:24px 24px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <p style="margin:0;font-size:12px;line-height:1.6;color:#9A8B7A;">You asked for this story on our store. We will not email you again unless you sign up.</p>
      <p style="margin:6px 0 0;font-size:12px;color:#B5A898;">&copy; {{current_year}} Jaal Yantra Textiles</p>
    </td></tr>

  </table>

</td></tr>
</table>
</body>
</html>`,
    variables: {
      title: "Product or design name",
      product_url: "Link back to the product page",
      steps: "Every production step: [{ label, date }]",
      makers: "Maker partner names",
      people: "People who made it, with role",
      materials: "Raw material names",
      materials_consumed: "Materials used, with quantity",
      energy: "Energy and labour lines",
      current_year: "Current year",
    },
    template_type: "transactional",
    is_active: true,
  },
  // Ops alerts for manual-carrier (India Post) inventory-order shipments.
  // Sent by workflows/inventory_orders/lib/manual-booking-alert.ts to
  // OPS_ALERT_EMAIL (default admin@jaalyantra.com).
  {
    name: "Admin — Manual Shipment Booking Requested",
    template_key: "manual-booking-requested-admin",
    from: "updates@updates.jaalyantra.com",
    subject: "📮 {{title}}: order {{order_id}}",
    html_content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light only" />
    <title>Booking requested</title>
  </head>
  <body style="margin:0; padding:0; background-color:#f4f2ee; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; opacity:0;">{{title}}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px; background-color:#ffffff; border-radius:12px; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#1c1b19;">

            <tr>
              <td style="padding:36px 36px 8px 36px;">
                <p style="margin:0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#b45309; font-weight:600;">Booking requested</p>
                <h1 style="margin:10px 0 0 0; font-size:24px; line-height:30px; font-weight:600; color:#1c1b19;">{{carrier}} booking requested by {{partner_name}}</h1>
                <p style="margin:12px 0 0 0; font-size:15px; line-height:23px; color:#55524c;">
                  {{partner_name}} wants a shipment sent by <strong style="color:#1c1b19;">{{carrier}}</strong> on inventory order <strong style="color:#1c1b19;">{{order_id}}</strong>. Nothing is booked yet: someone on the team has to book it on the carrier's side, then fill in the AWB and label on the order.
                </p>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 0 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Partner</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><strong>{{partner_name}}</strong></td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Inventory order</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><a href="{{admin_url}}" style="color:#2f6b4f;">{{order_id}}</a></td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Carrier</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{carrier}}</td>
                  </tr>
                  {{#if weight}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Weight</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{weight}}</td>
                  </tr>
                  {{/if}}
                  {{#if dimensions}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Dimensions (L × B × H)</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{dimensions}}</td>
                  </tr>
                  {{/if}}
                  {{#if pickup_date}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Pickup date</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{formatDate pickup_date dateStyle="medium"}}</td>
                  </tr>
                  {{/if}}
                  {{#if requested_at}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Requested</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{formatDate requested_at dateStyle="medium"}}{{#if requested_by}} by {{requested_by}}{{/if}}</td>
                  </tr>
                  {{/if}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Shipment id</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><span style="font-family:Menlo, Consolas, monospace; font-size:12px;">{{shipment_id}}</span></td>
                  </tr>
                </table>
              </td>
            </tr>

            {{#if notes}}
            <tr>
              <td style="padding:20px 36px 0 36px;">
                <p style="margin:0 0 8px 0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#8a867e; font-weight:600;">Partner's notes</p>
                <p style="margin:0; padding:14px 16px; background-color:#f4f2ee; border-radius:10px; font-size:14px; line-height:21px; color:#1c1b19; white-space:pre-line;">{{notes}}</p>
              </td>
            </tr>
            {{/if}}

            <tr>
              <td style="padding:28px 36px 0 36px;">
                <a href="{{admin_url}}" style="display:inline-block; background-color:#1c1b19; color:#ffffff; text-decoration:none; padding:12px 20px; border-radius:8px; font-size:14px; font-weight:600;">Open the order to book it</a>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 36px 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee; border-radius:10px;">
                  <tr>
                    <td style="padding:16px 20px; font-size:13px; line-height:20px; color:#55524c;">
                      <strong style="color:#1c1b19;">To finish:</strong> book the parcel with {{carrier}}, then fill in <em>Complete booking</em> on the order's Shipments card with the AWB and the label PDF. The partner sees them in their app straight away.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

          </table>
          <p style="margin:20px 0 0 0; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:12px; line-height:18px; color:#8a867e;">
            Jaal Yantra Textiles &middot; internal ops alert &middot; {{current_year}}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
`,
    variables: {
      title: "One-line summary (also the email preheader)",
      event: "requested | booked | cancelled",
      partner_name: "Partner name (falls back to partner id, then 'Unknown partner')",
      partner_id: "Partner id, or null",
      order_id: "Inventory order id",
      admin_url: "Deep link to the admin inventory order (/app/orders/inventory/:id)",
      shipment_id: "inventory_shipment id",
      carrier: "Carrier display name, e.g. India Post",
      carrier_code: "Carrier code, e.g. india_post",
      weight_grams: "Parcel weight in grams, or null",
      weight: "Display weight, e.g. '1.25 kg (1250 g)', or null",
      dimensions: "Display dimensions, e.g. '30 × 20 × 10 cm', or null",
      pickup_date: "Requested pickup date (YYYY-MM-DD), or null",
      notes: "The partner's notes on the request, or null",
      requested_at: "ISO time the partner requested it, or null",
      requested_by: "Partner admin email that requested it, or null",
      current_year: "Current year",
    },
    template_type: "transactional",
    is_active: true,
  },
  // Ops alerts for manual-carrier (India Post) inventory-order shipments.
  // Sent by workflows/inventory_orders/lib/manual-booking-alert.ts to
  // OPS_ALERT_EMAIL (default admin@jaalyantra.com).
  {
    name: "Admin — Manual Shipment Booked",
    template_key: "manual-booking-booked-admin",
    from: "updates@updates.jaalyantra.com",
    subject: "✅ {{title}}",
    html_content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light only" />
    <title>Booking completed</title>
  </head>
  <body style="margin:0; padding:0; background-color:#f4f2ee; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; opacity:0;">{{title}}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px; background-color:#ffffff; border-radius:12px; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#1c1b19;">

            <tr>
              <td style="padding:36px 36px 8px 36px;">
                <p style="margin:0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#2f6b4f; font-weight:600;">Booked</p>
                <h1 style="margin:10px 0 0 0; font-size:24px; line-height:30px; font-weight:600; color:#1c1b19;">{{carrier}} booked for {{partner_name}}: AWB {{awb}}</h1>
                <p style="margin:12px 0 0 0; font-size:15px; line-height:23px; color:#55524c;">
                  The {{carrier}} request on inventory order <strong style="color:#1c1b19;">{{order_id}}</strong> is booked{{#if booked_by}} by {{booked_by}}{{/if}}{{#if booked_at}} on {{formatDate booked_at dateStyle="medium"}}{{/if}}. The partner can now see the AWB and the label.
                </p>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 0 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Partner</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><strong>{{partner_name}}</strong></td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Inventory order</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><a href="{{admin_url}}" style="color:#2f6b4f;">{{order_id}}</a></td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Carrier</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{carrier}}</td>
                  </tr>
                  {{#if weight}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Weight</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{weight}}</td>
                  </tr>
                  {{/if}}
                  {{#if dimensions}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Dimensions (L × B × H)</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{dimensions}}</td>
                  </tr>
                  {{/if}}
                  {{#if pickup_date}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Pickup date</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{formatDate pickup_date dateStyle="medium"}}</td>
                  </tr>
                  {{/if}}
                  {{#if requested_at}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Requested</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{formatDate requested_at dateStyle="medium"}}{{#if requested_by}} by {{requested_by}}{{/if}}</td>
                  </tr>
                  {{/if}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">AWB</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><strong style="font-family:Menlo, Consolas, monospace;">{{awb}}</strong></td>
                  </tr>
                  {{#if tracking_url}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Tracking</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><a href="{{tracking_url}}" style="color:#2f6b4f;">Track parcel</a></td>
                  </tr>
                  {{/if}}
                  {{#if label_url}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Label</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><a href="{{label_url}}" style="color:#2f6b4f;">Download label (PDF)</a></td>
                  </tr>
                  {{/if}}
                  {{#if booking_notes}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Booking notes</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{booking_notes}}</td>
                  </tr>
                  {{/if}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Shipment id</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><span style="font-family:Menlo, Consolas, monospace; font-size:12px;">{{shipment_id}}</span></td>
                  </tr>
                </table>
              </td>
            </tr>

            {{#if notes}}
            <tr>
              <td style="padding:20px 36px 0 36px;">
                <p style="margin:0 0 8px 0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#8a867e; font-weight:600;">Partner's notes</p>
                <p style="margin:0; padding:14px 16px; background-color:#f4f2ee; border-radius:10px; font-size:14px; line-height:21px; color:#1c1b19; white-space:pre-line;">{{notes}}</p>
              </td>
            </tr>
            {{/if}}

            <tr>
              <td style="padding:28px 36px 0 36px;">
                <a href="{{admin_url}}" style="display:inline-block; background-color:#1c1b19; color:#ffffff; text-decoration:none; padding:12px 20px; border-radius:8px; font-size:14px; font-weight:600;">Open the order</a>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 36px 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee; border-radius:10px;">
                  <tr>
                    <td style="padding:16px 20px; font-size:13px; line-height:20px; color:#55524c;">
                      No action needed. This closes the earlier "booking requested" alert for this shipment.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

          </table>
          <p style="margin:20px 0 0 0; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:12px; line-height:18px; color:#8a867e;">
            Jaal Yantra Textiles &middot; internal ops alert &middot; {{current_year}}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
`,
    variables: {
      title: "One-line summary (also the email preheader)",
      event: "requested | booked | cancelled",
      partner_name: "Partner name (falls back to partner id, then 'Unknown partner')",
      partner_id: "Partner id, or null",
      order_id: "Inventory order id",
      admin_url: "Deep link to the admin inventory order (/app/orders/inventory/:id)",
      shipment_id: "inventory_shipment id",
      carrier: "Carrier display name, e.g. India Post",
      carrier_code: "Carrier code, e.g. india_post",
      weight_grams: "Parcel weight in grams, or null",
      weight: "Display weight, e.g. '1.25 kg (1250 g)', or null",
      dimensions: "Display dimensions, e.g. '30 × 20 × 10 cm', or null",
      pickup_date: "Requested pickup date (YYYY-MM-DD), or null",
      notes: "The partner's notes on the request, or null",
      requested_at: "ISO time the partner requested it, or null",
      requested_by: "Partner admin email that requested it, or null",
      current_year: "Current year",
      awb: "AWB / consignment number",
      tracking_url: "Carrier tracking link, or null",
      label_url: "Label PDF link, or null",
      booked_by: "Admin email that booked it, or null",
      booked_at: "ISO time it was booked",
      booking_notes: "Admin's notes on the booking, or null",
    },
    template_type: "transactional",
    is_active: true,
  },
  // Ops alerts for manual-carrier (India Post) inventory-order shipments.
  // Sent by workflows/inventory_orders/lib/manual-booking-alert.ts to
  // OPS_ALERT_EMAIL (default admin@jaalyantra.com).
  {
    name: "Admin — Manual Shipment Booking Cancelled",
    template_key: "manual-booking-cancelled-admin",
    from: "updates@updates.jaalyantra.com",
    subject: "❌ {{title}}: order {{order_id}}",
    html_content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light only" />
    <title>Booking cancelled</title>
  </head>
  <body style="margin:0; padding:0; background-color:#f4f2ee; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; opacity:0;">{{title}}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px; background-color:#ffffff; border-radius:12px; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#1c1b19;">

            <tr>
              <td style="padding:36px 36px 8px 36px;">
                <p style="margin:0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#b42318; font-weight:600;">Cancelled</p>
                <h1 style="margin:10px 0 0 0; font-size:24px; line-height:30px; font-weight:600; color:#1c1b19;">{{carrier}} booking cancelled for {{partner_name}}</h1>
                <p style="margin:12px 0 0 0; font-size:15px; line-height:23px; color:#55524c;">
                  The {{carrier}} {{#if was_booked}}booking{{#if awb}} (AWB <strong style="color:#1c1b19;">{{awb}}</strong>){{/if}}{{else}}request (not yet booked){{/if}} on inventory order <strong style="color:#1c1b19;">{{order_id}}</strong> was cancelled{{#if cancelled_by}} by {{cancelled_by}}{{/if}}{{#if cancelled_at}} on {{formatDate cancelled_at dateStyle="medium"}}{{/if}}.
                </p>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 0 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Partner</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><strong>{{partner_name}}</strong></td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Inventory order</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><a href="{{admin_url}}" style="color:#2f6b4f;">{{order_id}}</a></td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Carrier</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{carrier}}</td>
                  </tr>
                  {{#if weight}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Weight</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{weight}}</td>
                  </tr>
                  {{/if}}
                  {{#if dimensions}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Dimensions (L × B × H)</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{dimensions}}</td>
                  </tr>
                  {{/if}}
                  {{#if pickup_date}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Pickup date</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{formatDate pickup_date dateStyle="medium"}}</td>
                  </tr>
                  {{/if}}
                  {{#if requested_at}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Requested</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{formatDate requested_at dateStyle="medium"}}{{#if requested_by}} by {{requested_by}}{{/if}}</td>
                  </tr>
                  {{/if}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Was</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;">{{#if was_booked}}Booked{{else}}Waiting to be booked{{/if}}</td>
                  </tr>
                  {{#if awb}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">AWB</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><span style="font-family:Menlo, Consolas, monospace;">{{awb}}</span></td>
                  </tr>
                  {{/if}}
                  <tr>
                    <td style="padding:10px 0; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#8a867e; width:40%;">Shipment id</td>
                    <td style="padding:10px 0 10px 16px; border-top:1px solid #ece9e3; font-size:14px; line-height:20px; color:#1c1b19;"><span style="font-family:Menlo, Consolas, monospace; font-size:12px;">{{shipment_id}}</span></td>
                  </tr>
                </table>
              </td>
            </tr>

            {{#if notes}}
            <tr>
              <td style="padding:20px 36px 0 36px;">
                <p style="margin:0 0 8px 0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#8a867e; font-weight:600;">Partner's notes</p>
                <p style="margin:0; padding:14px 16px; background-color:#f4f2ee; border-radius:10px; font-size:14px; line-height:21px; color:#1c1b19; white-space:pre-line;">{{notes}}</p>
              </td>
            </tr>
            {{/if}}
            <tr>
              <td style="padding:20px 36px 0 36px;">
                <p style="margin:0 0 8px 0; font-size:12px; line-height:16px; letter-spacing:0.12em; text-transform:uppercase; color:#8a867e; font-weight:600;">Reason</p>
                <p style="margin:0; padding:14px 16px; background-color:#fdf3f2; border-radius:10px; font-size:14px; line-height:21px; color:#1c1b19; white-space:pre-line;">{{#if reason}}{{reason}}{{else}}No reason given.{{/if}}</p>
              </td>
            </tr>

            <tr>
              <td style="padding:28px 36px 0 36px;">
                <a href="{{admin_url}}" style="display:inline-block; background-color:#1c1b19; color:#ffffff; text-decoration:none; padding:12px 20px; border-radius:8px; font-size:14px; font-weight:600;">Open the order</a>
              </td>
            </tr>

            <tr>
              <td style="padding:24px 36px 36px 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f2ee; border-radius:10px;">
                  <tr>
                    <td style="padding:16px 20px; font-size:13px; line-height:20px; color:#55524c;">
                      {{#if was_booked}}If the parcel was already booked with {{carrier}}, cancel it on the carrier's side too: this only marks our record cancelled.{{else}}Nothing was booked, so there is nothing to undo on the carrier's side.{{/if}}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

          </table>
          <p style="margin:20px 0 0 0; font-family:-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:12px; line-height:18px; color:#8a867e;">
            Jaal Yantra Textiles &middot; internal ops alert &middot; {{current_year}}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>
`,
    variables: {
      title: "One-line summary (also the email preheader)",
      event: "requested | booked | cancelled",
      partner_name: "Partner name (falls back to partner id, then 'Unknown partner')",
      partner_id: "Partner id, or null",
      order_id: "Inventory order id",
      admin_url: "Deep link to the admin inventory order (/app/orders/inventory/:id)",
      shipment_id: "inventory_shipment id",
      carrier: "Carrier display name, e.g. India Post",
      carrier_code: "Carrier code, e.g. india_post",
      weight_grams: "Parcel weight in grams, or null",
      weight: "Display weight, e.g. '1.25 kg (1250 g)', or null",
      dimensions: "Display dimensions, e.g. '30 × 20 × 10 cm', or null",
      pickup_date: "Requested pickup date (YYYY-MM-DD), or null",
      notes: "The partner's notes on the request, or null",
      requested_at: "ISO time the partner requested it, or null",
      requested_by: "Partner admin email that requested it, or null",
      current_year: "Current year",
      awb: "AWB when it had been booked, else null",
      reason: "Cancellation reason, or null",
      cancelled_by: "Admin email that cancelled it, or null",
      cancelled_at: "ISO time of the cancellation",
      previous_status: "Shipment status before the cancel (booking_pending, created, ...)",
      was_booked: "true when it had been booked (had left booking_pending)",
    },
    template_type: "transactional",
    is_active: true,
  },
]

export default async function seedEmailTemplates({ container }: { container: any }) {
  const emailTemplatesService = container.resolve(EMAIL_TEMPLATES_MODULE)
  
  console.log("Seeding email templates...")
  
  for (const templateData of emailTemplatesData) {
    let existingTemplate: any = null

    try {
      existingTemplate = await emailTemplatesService.getTemplateByKey(templateData.template_key)
    } catch (error: any) {
      const isMissingTemplate =
        error instanceof MedusaError && error.type === MedusaError.Types.NOT_FOUND

      if (!isMissingTemplate) {
        console.error(`Failed to inspect template '${templateData.template_key}':`, error.message)
        continue
      }
    }

    if (existingTemplate) {
      console.log(`Template '${templateData.template_key}' already exists, skipping...`)
      continue
    }

    try {
      await emailTemplatesService.createEmailTemplates(templateData)
      console.log(`Created email template: ${templateData.name}`)
    } catch (error: any) {
      console.error(`Failed to create template '${templateData.name}':`, error.message)
    }
  }
  
  console.log("Email templates seeding completed!")
}
