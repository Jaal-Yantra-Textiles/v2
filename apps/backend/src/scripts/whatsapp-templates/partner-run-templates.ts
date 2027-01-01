/**
 * Canonical WhatsApp template spec for partner production-run notifications.
 *
 * Each entry defines one template *name* with one or more language
 * variants. Meta treats each language as a separate approval so the
 * management script (src/scripts/manage-whatsapp-templates.ts) submits
 * them individually to each configured WABA.
 *
 * Editing rules:
 *   - Body structure (variable count, button count) MUST be identical
 *     across languages on the same template. Meta enforces this.
 *   - When you change wording, Meta re-reviews the template — approval
 *     can take minutes or hours, occasionally longer. Prefer the
 *     sync-new mode in the management script to add a `_v2` suffix and
 *     review alongside the live version.
 *   - Button TITLES are what the webhook delivers when the partner taps
 *     — so the inbound handler (whatsapp-message-handler.ts) must know
 *     every localized title. See BUTTON_TITLE_ACTIONS below.
 */

export type ButtonSpec =
  | { type: "QUICK_REPLY"; text: string }
  // A URL button whose `url` ends in `{{1}}` is a *dynamic* URL button: Meta
  // requires an `example` (the full URL with a sample suffix) at approval
  // time, and the runtime must pass a per-send suffix value (see
  // send-whatsapp.ts `url_button_token`). Static URLs omit `example`.
  | { type: "URL"; text: string; url: string; example?: string[] }
  | { type: "PHONE_NUMBER"; text: string; phone_number: string }

/**
 * Optional media header attached to a template. Templates with a media
 * header are exempt from WhatsApp's 24-hour customer-care window — the
 * primary reason we use them for reminders that need to reach partners
 * who haven't replied recently.
 *
 * Meta needs an `example_url` (publicly accessible) at approval time so
 * its reviewers can preview the rendering. At send time the runtime
 * passes the per-message image as a header parameter; if the runtime
 * doesn't pass one, recipients see the example image.
 *
 * Today only IMAGE is wired through; VIDEO / DOCUMENT extensions slot
 * in at the same `format` field with their respective example URLs.
 */
export type HeaderSpec = {
  format: "IMAGE"
  /**
   * Publicly-reachable URL Meta downloads during template review. Used
   * as the fallback header when the runtime doesn't provide a per-send
   * image parameter. Should point at a representative brand asset.
   */
  example_url: string
}

export interface TemplateLanguageVariant {
  /** BCP-47 / Meta locale code, e.g. "en", "hi", "en_US". */
  language: string
  /**
   * Body with positional placeholders `{{1}}`, `{{2}}`, ... . Meta
   * requires at least one example string per placeholder at approval time.
   */
  body: string
  /**
   * Example values (one per placeholder, same order). Only used for Meta
   * approval — Meta rejects templates without plausible examples.
   */
  examples: string[]
  buttons?: ButtonSpec[]
  /** Optional short footer line. Meta caps at 60 chars. */
  footer?: string
  /**
   * Optional media header. When set, the management script emits a
   * `HEADER` component during template create — making the template
   * eligible for sends outside the 24-hour customer-care window.
   * Same header config typically applies across languages, but it's
   * declared per-variant so language-specific assets are possible.
   */
  header?: HeaderSpec
}

export interface TemplateSpec {
  name: string
  category: "UTILITY" | "MARKETING" | "AUTHENTICATION"
  languages: TemplateLanguageVariant[]
}

// ──────────────────────────────────────────────────────────────────────────────
// Shared header example
//
// The 3 reminder templates share the same example image. Meta downloads this
// URL during template review to render the preview, and falls back to it at
// send time when the runtime doesn't pass a per-message header parameter.
// It MUST be a publicly reachable image (Meta's resumable-upload rejects a
// non-image body — the previous cicilabel.com/static path served the site's
// HTML fallback and broke header upload). Override via env
// (WHATSAPP_REMINDER_HEADER_EXAMPLE_URL, wired from SSM in the copilot
// manifests) to swap in a branded asset without a code deploy.
// ──────────────────────────────────────────────────────────────────────────────

const REMINDER_HEADER_EXAMPLE_URL =
  process.env.WHATSAPP_REMINDER_HEADER_EXAMPLE_URL ||
  "https://automatic.jaalyantra.com/automatica/logo.png"

// ──────────────────────────────────────────────────────────────────────────────
// Reminder action button (dynamic URL)
//
// The reminder templates carry a single dynamic URL button whose {{1}} suffix
// is a partner deep-link token (a wa_token JWT — see whatsapp-deeplink.ts). A
// tap opens the partner portal, which exchanges the token via /partners/wa-auth
// and lands the partner *authenticated* on the specific run (the run id is
// encoded in the token). This makes reminders action-oriented — the partner
// accepts / starts / updates from the real portal form (mirroring the exact
// API), no password, and — crucially — the button rides on the media-header
// template so it delivers OUTSIDE Meta's 24-hour window, unlike a free-form
// follow-up.
//
// The base is baked into the approved template (static per Meta), overridable
// per environment via PARTNER_PORTAL_URL so staging can approve against its own
// portal. The landing path is a protected route; partner-ui's ProtectedRoute
// reads `wa_token` from the query on any protected page, exchanges it, then
// navigates to the backend-returned redirect. The runtime fills {{1}} via
// send_whatsapp's `url_button_token` option.
// ──────────────────────────────────────────────────────────────────────────────

const REMINDER_ACTION_BASE = (
  process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com"
).replace(/\/$/, "")

/** Dynamic URL button target — {{1}} is filled per-send with the wa_token. */
const REMINDER_ACTION_URL = `${REMINDER_ACTION_BASE}/production-runs?wa_token={{1}}`

/** Sample URL Meta shows reviewers at approval time (dynamic buttons need it). */
const REMINDER_ACTION_EXAMPLE = [
  `${REMINDER_ACTION_BASE}/production-runs?wa_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcnRuXzAxIiwicnVuX2lkIjoicHJ1bl8wMUFCQyJ9.s1gnatureExample`,
]

// ──────────────────────────────────────────────────────────────────────────────
// Template definitions
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Sent when a production run is assigned to a partner. The only template
 * with interactive buttons — partners act on it directly from WhatsApp.
 * Button variables aren't supported per-message, so the inbound handler
 * reads `conversation.metadata.pending_run_id` to map a tap to the run.
 */
const TEMPLATE_ASSIGNED: TemplateSpec = {
  name: "jyt_production_run_assigned_v3",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      body:
        "Hi {{1}}, you have a new production run.\n\n" +
        "*Design:* {{2}}\n" +
        "*Quantity:* {{3}}\n" +
        "*Run ID:* {{4}}\n\n" +
        "Tap a button below to take action.",
      examples: ["Rajesh", "Block Print Kurta", "250", "prun_01ABC"],
      // Meta rejects emoji, variables, newlines or formatting chars inside
      // template QUICK_REPLY buttons (subcode 2388060). Plain text only.
      buttons: [
        { type: "QUICK_REPLY", text: "Accept" },
        { type: "QUICK_REPLY", text: "Decline" },
        { type: "QUICK_REPLY", text: "View" },
      ],
    },
    {
      language: "hi",
      body:
        "नमस्ते {{1}}, आपके लिए एक नया प्रोडक्शन रन है।\n\n" +
        "*डिज़ाइन:* {{2}}\n" +
        "*मात्रा:* {{3}}\n" +
        "*रन आईडी:* {{4}}\n\n" +
        "कार्रवाई के लिए नीचे दिए गए बटन पर टैप करें।",
      examples: ["राजेश", "ब्लॉक प्रिंट कुर्ता", "250", "prun_01ABC"],
      buttons: [
        { type: "QUICK_REPLY", text: "स्वीकार करें" },
        { type: "QUICK_REPLY", text: "मना करें" },
        { type: "QUICK_REPLY", text: "देखें" },
      ],
    },
  ],
}

const TEMPLATE_CANCELLED: TemplateSpec = {
  name: "jyt_production_run_cancelled_v3",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      // Meta rejects template bodies with too few words per variable
      // (subcode 2388293) and bodies that end on a variable (2388299).
      // Both fixed here by padding content and adding a trailing line.
      body:
        "Hi {{1}}, we're writing to let you know that production run {{2}} " +
        "for design {{3}} has been cancelled by the production team.\n\n" +
        "*Reason:* {{4}}\n\n" +
        "Please reach out to the admin team if you have any questions " +
        "about this change.",
      examples: ["Rajesh", "prun_01ABC", "Block Print Kurta", "Material shortage"],
    },
    {
      language: "hi",
      body:
        "नमस्ते {{1}}, हम आपको सूचित करना चाहते हैं कि प्रोडक्शन रन {{2}} " +
        "(डिज़ाइन: {{3}}) प्रोडक्शन टीम द्वारा रद्द कर दिया गया है।\n\n" +
        "*कारण:* {{4}}\n\n" +
        "इस बदलाव के बारे में कोई प्रश्न होने पर कृपया एडमिन टीम से " +
        "संपर्क करें।",
      examples: ["राजेश", "prun_01ABC", "ब्लॉक प्रिंट कुर्ता", "सामग्री की कमी"],
    },
  ],
}

const TEMPLATE_COMPLETED: TemplateSpec = {
  name: "jyt_production_run_completed_v3",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      body:
        "Hi {{1}}, production run {{2}} ({{3}}) is marked complete.\n\n" +
        "*Produced quantity:* {{4}}\n\n" +
        "Thanks for the quick turnaround.",
      examples: ["Rajesh", "prun_01ABC", "Block Print Kurta", "245"],
    },
    {
      language: "hi",
      body:
        "नमस्ते {{1}}, प्रोडक्शन रन {{2}} ({{3}}) पूरा हो गया है।\n\n" +
        "*उत्पादित मात्रा:* {{4}}\n\n" +
        "त्वरित कार्य के लिए धन्यवाद।",
      examples: ["राजेश", "prun_01ABC", "ब्लॉक प्रिंट कुर्ता", "245"],
    },
  ],
}

/**
 * Reminder fired when a run sits in `status='sent_to_partner'` for >24h
 * without an `accepted_at`. Driven by the scheduled discoverer flow
 * (src/scripts/seed-production-run-reminders-flow.ts) which emits
 * `production_run.reminder_assignment_pending` events.
 *
 * Variables (must stay in this order — the seed maps them positionally):
 *   {{1}} partner name
 *   {{2}} design name
 *   {{3}} run id
 *   {{4}} days since assignment
 *
 * Action-oriented (#1093): a single dynamic URL button opens the run
 * authenticated (see REMINDER_ACTION_URL) so the partner can Accept /
 * Decline from the real portal form. The IMAGE header carries the design
 * thumbnail and exempts the send from the 24-hour customer-care window —
 * so both the reminder AND its action button reach partners who haven't
 * replied recently, which a free-form follow-up never could.
 */
const TEMPLATE_REMINDER_PENDING: TemplateSpec = {
  name: "jyt_production_run_reminder_pending_v3",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      header: {
        format: "IMAGE",
        example_url: REMINDER_HEADER_EXAMPLE_URL,
      },
      body:
        "Hi {{1}}, a quick reminder — production run {{3}} for design " +
        "{{2}} has been waiting for your response.\n\n" +
        "*Waiting since:* {{4}} day(s) ago\n\n" +
        "Tap *Review request* below to open it — you'll be signed in " +
        "automatically — then Accept or Decline. Reply here if you need help.",
      examples: ["Rajesh", "Block Print Kurta", "prun_01ABC", "2"],
      buttons: [
        {
          type: "URL",
          text: "Review request",
          url: REMINDER_ACTION_URL,
          example: REMINDER_ACTION_EXAMPLE,
        },
      ],
    },
    {
      language: "hi",
      header: {
        format: "IMAGE",
        example_url: REMINDER_HEADER_EXAMPLE_URL,
      },
      body:
        "नमस्ते {{1}}, याद दिला रहे हैं — डिज़ाइन {{2}} के लिए प्रोडक्शन " +
        "रन {{3}} अभी भी आपके उत्तर की प्रतीक्षा में है।\n\n" +
        "*प्रतीक्षा अवधि:* {{4}} दिन\n\n" +
        "नीचे *अनुरोध देखें* पर टैप करें — आप अपने-आप साइन-इन हो जाएंगे " +
        "— फिर स्वीकार करें या मना करें। मदद चाहिए तो यहीं उत्तर दें।",
      examples: ["राजेश", "ब्लॉक प्रिंट कुर्ता", "prun_01ABC", "2"],
      buttons: [
        {
          type: "URL",
          text: "अनुरोध देखें",
          url: REMINDER_ACTION_URL,
          example: REMINDER_ACTION_EXAMPLE,
        },
      ],
    },
  ],
}

/**
 * Reminder fired when `accepted_at` is set but `started_at` is null after
 * 24h. Variables (positional, must match the seed's vars array):
 *   {{1}} partner name
 *   {{2}} design name
 *   {{3}} run id
 *   {{4}} days since acceptance
 */
const TEMPLATE_REMINDER_NOT_STARTED: TemplateSpec = {
  name: "jyt_production_run_reminder_not_started_v3",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      header: {
        format: "IMAGE",
        example_url: REMINDER_HEADER_EXAMPLE_URL,
      },
      body:
        "Hi {{1}}, just checking in — you've accepted production run " +
        "{{3}} for design {{2}}, but we haven't seen it start yet.\n\n" +
        "*Days since acceptance:* {{4}}\n\n" +
        "Tap *Start run* below to open it — you'll be signed in " +
        "automatically — and mark it started. Reply here if you're blocked.",
      examples: ["Rajesh", "Block Print Kurta", "prun_01ABC", "2"],
      buttons: [
        {
          type: "URL",
          text: "Start run",
          url: REMINDER_ACTION_URL,
          example: REMINDER_ACTION_EXAMPLE,
        },
      ],
    },
    {
      language: "hi",
      header: {
        format: "IMAGE",
        example_url: REMINDER_HEADER_EXAMPLE_URL,
      },
      body:
        "नमस्ते {{1}}, बस संपर्क कर रहे हैं — आपने डिज़ाइन {{2}} के लिए " +
        "प्रोडक्शन रन {{3}} स्वीकार किया है, लेकिन काम अभी शुरू नहीं " +
        "हुआ है।\n\n" +
        "*स्वीकृति के बाद के दिन:* {{4}}\n\n" +
        "नीचे *रन शुरू करें* पर टैप करें — आप अपने-आप साइन-इन हो जाएंगे " +
        "— और इसे शुरू के रूप में चिह्नित करें। बाधा हो तो यहीं उत्तर दें।",
      examples: ["राजेश", "ब्लॉक प्रिंट कुर्ता", "prun_01ABC", "2"],
      buttons: [
        {
          type: "URL",
          text: "रन शुरू करें",
          url: REMINDER_ACTION_URL,
          example: REMINDER_ACTION_EXAMPLE,
        },
      ],
    },
  ],
}

/**
 * Reminder fired when `status='in_progress'` but no produced-quantity
 * activity for >72h. Variables (positional, must match the seed's vars
 * array):
 *   {{1}} partner name
 *   {{2}} design name
 *   {{3}} run id
 *   {{4}} produced quantity (so far)
 *   {{5}} total / target quantity
 */
const TEMPLATE_REMINDER_IDLE: TemplateSpec = {
  name: "jyt_production_run_reminder_idle_v3",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      header: {
        format: "IMAGE",
        example_url: REMINDER_HEADER_EXAMPLE_URL,
      },
      body:
        "Hi {{1}}, checking in on production run {{3}} for design {{2}} " +
        "— it's been quiet for a few days.\n\n" +
        "*Progress:* {{4}} of {{5}} pieces produced\n\n" +
        "Tap *Update progress* below to open it — you'll be signed in " +
        "automatically — and log a fresh produced-quantity update. Reply " +
        "here if you're blocked.",
      examples: ["Rajesh", "Block Print Kurta", "prun_01ABC", "120", "250"],
      buttons: [
        {
          type: "URL",
          text: "Update progress",
          url: REMINDER_ACTION_URL,
          example: REMINDER_ACTION_EXAMPLE,
        },
      ],
    },
    {
      language: "hi",
      header: {
        format: "IMAGE",
        example_url: REMINDER_HEADER_EXAMPLE_URL,
      },
      body:
        "नमस्ते {{1}}, डिज़ाइन {{2}} के लिए प्रोडक्शन रन {{3}} पर अपडेट " +
        "चाहिए — कुछ दिनों से कोई गतिविधि नहीं है।\n\n" +
        "*प्रगति:* {{5}} में से {{4}} पीस पूरे\n\n" +
        "नीचे *प्रगति अपडेट करें* पर टैप करें — आप अपने-आप साइन-इन हो " +
        "जाएंगे — और ताज़ा उत्पादित मात्रा दर्ज करें। बाधा हो तो यहीं " +
        "उत्तर दें।",
      examples: ["राजेश", "ब्लॉक प्रिंट कुर्ता", "prun_01ABC", "120", "250"],
      buttons: [
        {
          type: "URL",
          text: "प्रगति अपडेट करें",
          url: REMINDER_ACTION_URL,
          example: REMINDER_ACTION_EXAMPLE,
        },
      ],
    },
  ],
}

/**
 * The very first message a partner gets — fired from the admin UI's
 * "Connect on WhatsApp" button (src/api/admin/partners/[id]/whatsapp-verify).
 * Keep deliberately generic — this is the conversation opener; the partner
 * consent/language flow takes over once they reply.
 *
 * No buttons (Meta treats onboarding buttons as marketing on a lot of
 * accounts, and the consent flow asks its own interactive question once
 * the window opens). Two variables: partner name + business name.
 */
const TEMPLATE_PARTNER_WELCOME: TemplateSpec = {
  name: "jyt_partner_welcome_v1",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      body:
        "Hi {{1}}, welcome to {{2}}'s partner network on WhatsApp. " +
        "We'll use this number to keep you updated on production runs " +
        "and coordinate work.\n\n" +
        "Please reply to this message so we can confirm your connection.",
      examples: ["Rajesh", "JYT Textiles"],
    },
    {
      language: "hi",
      body:
        "नमस्ते {{1}}, व्हाट्सएप पर {{2}} के पार्टनर नेटवर्क में आपका स्वागत है। " +
        "हम इस नंबर का उपयोग आपको प्रोडक्शन रन के अपडेट भेजने और काम के समन्वय " +
        "के लिए करेंगे।\n\n" +
        "कृपया इस संदेश का उत्तर दें ताकि हम आपका कनेक्शन पुष्ट कर सकें।",
      examples: ["राजेश", "JYT Textiles"],
    },
  ],
}


// ─────────────────────────────────────────────────────────────────────────────
// The PROSE CARRIER (#2122)
//
// Every other template here interleaves its variables with fixed prose —
// "Hi {{1}}, your run {{3}} for {{2}}…". That shape needs a NEW Meta review for
// every new thing we might want to say, which is what made free-form reminders
// look impossible.
//
// This one inverts it: the template is the ENVELOPE and `{{1}}` carries the
// whole message, composed per partner per moment. One approval, and any visual
// flow can use it by pointing at this name instead of growing the `vars: [...]`
// map.
//
// 🔴 The body neither STARTS nor ENDS with the variable, and both halves are
// load-bearing. Meta rejects a body made only of placeholders, and it also
// rejects one that merely opens or closes with one:
//
//     code=100 subcode=2388299 "Leading or trailing params not allowed —
//     Variables can't be at the start or end of the template."
//
// This template was written as `"{{1}}\n\nReply to this message…"` and was
// therefore UNAPPROVABLE from the day it was added. Nobody knew, because it
// had never been submitted — a spec is not an approval, and an unsubmitted
// spec is not even a rejection. All three variants failed on first submission
// (2026-09-18) across both WABAs.
//
// The lead-in below is the fix the original note prescribed. Keep it short, and
// keep it a STATEMENT OF SENDER rather than a greeting: the composed sentence
// already opens with "Hi <partner>", so a second greeting here reads like two
// people talking over each other.
//
// 🔑 No IMAGE header and no URL button, unlike the three reminder templates.
// Both were dropped on purpose (founder, 2026-09-18):
//
//   • A header image on every message is noise once the message itself says
//     something specific, and an IMAGE-header template REQUIRES a real URL on
//     every send (code 132012 otherwise) — one more way for a send to fail.
//   • The deep-link button is better sent WHEN ASKED. A partner who replies is
//     inside the 24-hour window, where a free-form message may contain a URL
//     freely — so `generatePartnerDeeplink` can hand them a pre-signed link that
//     logs them straight in, at the moment they actually want it, instead of a
//     button nobody taps on every message.
//
// That also keeps this template a plain text one, which is the cheapest and
// least rejection-prone shape Meta offers.
// ─────────────────────────────────────────────────────────────────────────────
const TEMPLATE_PARTNER_MESSAGE: TemplateSpec = {
  name: "jyt_partner_message_v1",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      body: "A note from JYT Textiles.\n\n{{1}}\n\nReply to this message and we'll pick it up from here.",
      examples: [
        "Hi Bharani Naturals, this is JYT Textiles. We've set you up on WhatsApp so we can send you production work and answer questions here. Have a look when you get a moment.",
      ],
      footer: "JYT Textiles",
    },
    {
      language: "hi",
      body: "JYT Textiles की ओर से एक संदेश.\n\n{{1}}\n\nइस संदेश का उत्तर दें, हम यहीं से आगे बात करेंगे।",
      examples: [
        "नमस्ते Bharani Naturals, यह JYT Textiles है। हमने आपको व्हाट्सएप पर जोड़ दिया है ताकि हम यहीं से काम भेज सकें।",
      ],
      footer: "JYT Textiles",
    },
  ],
}

/**
 * #1232 — the one final reminder for a run accepted and never started, for
 * partners outside the 24-hour window. {{1}} name, {{2}} design name(s) and order number.
 * The free text inside the window is `composeFinalStartReminder`; keep the
 * words the same. No header, no buttons.
 *
 * "hi" is written in Hinglish, not Devanagari like the templates above: Meta
 * has one Hindi code, and a partner who chose Hindi reads Hinglish from us
 * (`proseLanguageFor`). These are the words the founder approved.
 *
 * ⚠️ Must be APPROVED in Meta before the reminder can reach these partners.
 */
const TEMPLATE_FINAL_START_REMINDER: TemplateSpec = {
  name: "jyt_production_run_final_start_reminder_v1",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      body:
        "Hello {{1}}, you accepted the work on {{2}}. Please start it, " +
        "so our record of accepted work stays correct.",
      examples: ["Rajesh", "Block Print Kurta (order #5017)"],
      footer: "JYT Textiles",
    },
    {
      language: "hi",
      body:
        "Namaste {{1}} ji, aapne {{2}} ka kaam accept kiya tha. Kripya isko shuru kar lijiye, " +
        "taaki accept kiye kaam ka record sahi rahe.",
      examples: ["Rajesh", "Block Print Kurta (order #5017)"],
      footer: "JYT Textiles",
    },
  ],
}

/** The same words under the design's photo. Used when there is a picture Meta will take. */
const TEMPLATE_FINAL_START_REMINDER_PHOTO: TemplateSpec = {
  ...TEMPLATE_FINAL_START_REMINDER,
  name: "jyt_production_run_final_start_reminder_photo_v1",
  languages: TEMPLATE_FINAL_START_REMINDER.languages.map((l) => ({
    ...l,
    header: { format: "IMAGE" as const, example_url: REMINDER_HEADER_EXAMPLE_URL },
  })),
}

/**
 * A producer's message to the maker on their work, for makers outside the
 * 24-hour window (`lib/work-messages.ts`). {{1}} maker, {{2}} producer,
 * {{3}} the work, {{4}} the message. The button's {{1}} is the page's path
 * without its leading slash. As submitted to Meta on 2026-12-29; "hi" is
 * Hinglish, as above.
 */
const TEMPLATE_PARTNER_WORK_MESSAGE: TemplateSpec = {
  name: "jyt_partner_work_message_v1",
  category: "UTILITY",
  languages: [
    {
      language: "en",
      body: "Hello {{1}}, {{2}} has sent you a message on JYT about {{3}}: {{4}} Please open the job in the JYT app to answer them.",
      examples: ["Rajesh", "Sample Looms", "Block Print Kurta (order #5017)", "Can you send a photo of the first piece?"],
      footer: "JYT Textiles",
      buttons: [{ type: "URL", text: "Open job", url: "https://partner.jaalyantra.com/{{1}}", example: ["https://partner.jaalyantra.com/production-runs/sample"] }],
    },
    {
      language: "hi",
      body: "Namaste {{1}}, {{2}} ne JYT par {{3}} ke baare mein message bheja hai: {{4}} Jawab dene ke liye JYT app mein kaam kholiye.",
      examples: ["Rajesh", "Sample Looms", "Block Print Kurta (order #5017)", "Kya aap pehle piece ki photo bhej sakte hain?"],
      footer: "JYT Textiles",
      buttons: [{ type: "URL", text: "Open job", url: "https://partner.jaalyantra.com/{{1}}", example: ["https://partner.jaalyantra.com/production-runs/sample"] }],
    },
  ],
}

export const PARTNER_RUN_TEMPLATES: TemplateSpec[] = [
  TEMPLATE_PARTNER_WELCOME,
  TEMPLATE_PARTNER_MESSAGE,
  TEMPLATE_ASSIGNED,
  TEMPLATE_CANCELLED,
  TEMPLATE_COMPLETED,
  TEMPLATE_REMINDER_PENDING,
  TEMPLATE_REMINDER_NOT_STARTED,
  TEMPLATE_REMINDER_IDLE,
  TEMPLATE_FINAL_START_REMINDER,
  TEMPLATE_FINAL_START_REMINDER_PHOTO,
  TEMPLATE_PARTNER_WORK_MESSAGE,
]

/**
 * Canonical template-name constants consumed by routes/subscribers that
 * need to reference specific templates by name. Importing from here means
 * when we bump a suffix (e.g. welcome_v1 → welcome_v2) the caller just
 * recompiles — no sed across the repo.
 */
export const TEMPLATE_NAMES = {
  PARTNER_WELCOME: TEMPLATE_PARTNER_WELCOME.name,
  /** #2122 — the prose carrier: one free-text variable, no header, no buttons. */
  PARTNER_MESSAGE: TEMPLATE_PARTNER_MESSAGE.name,
  /** A producer's message to a maker. Four body variables and an "Open job" button. */
  PARTNER_WORK_MESSAGE: TEMPLATE_PARTNER_WORK_MESSAGE.name,
  RUN_ASSIGNED: TEMPLATE_ASSIGNED.name,
  RUN_CANCELLED: TEMPLATE_CANCELLED.name,
  RUN_COMPLETED: TEMPLATE_COMPLETED.name,
  RUN_REMINDER_PENDING: TEMPLATE_REMINDER_PENDING.name,
  RUN_REMINDER_NOT_STARTED: TEMPLATE_REMINDER_NOT_STARTED.name,
  RUN_REMINDER_IDLE: TEMPLATE_REMINDER_IDLE.name,
  RUN_FINAL_START_REMINDER: TEMPLATE_FINAL_START_REMINDER.name,
  RUN_FINAL_START_REMINDER_PHOTO: TEMPLATE_FINAL_START_REMINDER_PHOTO.name,
} as const

// ──────────────────────────────────────────────────────────────────────────────
// Button-title → action map
//
// Quick-reply buttons in approved templates arrive on the webhook as their
// localized display text (not a stable id). The inbound handler reads this
// map to translate "✅ स्वीकार करें" → "accept" regardless of language.
//
// Keep in sync with the `buttons` arrays above — every button title must
// appear here or the handler won't know what to do with a tap.
// ──────────────────────────────────────────────────────────────────────────────

export const BUTTON_TITLE_ACTIONS: Record<string, "accept" | "decline" | "view"> = {
  // Template buttons (Meta strips any emoji/formatting anyway)
  "Accept": "accept",
  "Decline": "decline",
  "View": "view",
  "स्वीकार करें": "accept",
  "मना करें": "decline",
  "देखें": "view",
  // Legacy emoji variants — kept so taps on older interactive (non-template)
  // messages built via sendProductionRunAssignment still route correctly.
  // Those messages carry explicit ids so this map isn't usually consulted,
  // but there's no cost to having both spellings.
  "✅ Accept": "accept",
  "✖️ Decline": "decline",
  "📄 View": "view",
  "✅ स्वीकार करें": "accept",
  "✖️ मना करें": "decline",
  "📄 देखें": "view",
}

// ──────────────────────────────────────────────────────────────────────────────
// Per-platform language policy
//
// Governs which language variants get submitted to each WABA when the
// management script runs. Defaults heuristic:
//   - any platform whose country_codes include "+91" → [en, hi]
//   - every other platform                           → [en]
//
// Override per environment with WHATSAPP_PLATFORM_LANGUAGES, e.g.
//   WHATSAPP_PLATFORM_LANGUAGES="AU=en;IN=en,hi;Europe=en,it"
// matched against platform.api_config.label (case-insensitive).
// ──────────────────────────────────────────────────────────────────────────────

export function languagesForPlatform(platform: any): string[] {
  const override = process.env.WHATSAPP_PLATFORM_LANGUAGES
  if (override) {
    const label = (platform?.api_config?.label ?? "").toLowerCase()
    for (const chunk of override.split(";")) {
      const [k, v] = chunk.split("=").map((s) => s.trim())
      if (k && v && k.toLowerCase() === label) {
        return v.split(",").map((l) => l.trim()).filter(Boolean)
      }
    }
  }

  const codes: string[] = Array.isArray(platform?.api_config?.country_codes)
    ? platform.api_config.country_codes
    : []

  if (codes.some((c: string) => c.startsWith("+91"))) {
    return ["en", "hi"]
  }
  return ["en"]
}
