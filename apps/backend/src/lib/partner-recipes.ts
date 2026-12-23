/**
 * Partner recipes: short, ordered chains of partner MCP tool calls.
 *
 * A tool row says what ONE call does. A recipe says which calls a whole job
 * takes, in what order, what has to be known before each one, and where the
 * partner has to say yes first. A model connected to the partner MCP (ChatGPT,
 * Claude, or the in-app assistant) reads one with `get_recipe` and follows it,
 * instead of working the order out from two hundred tool descriptions.
 *
 * Rules for this file:
 *  - Every `tool` is a name in PARTNER_MCP_TOOLS. The unit spec fails on a
 *    name that is not there, so a renamed tool cannot leave a dead step.
 *  - Every step whose tool is `sensitive` (or a DELETE) carries
 *    `confirm_with_partner`. The spec checks that too.
 *  - A step says only what its registry row says. Do not describe behaviour
 *    here that the tool's own description does not promise.
 *  - Plain short English. The reader may relay these words to the partner.
 *
 * Static on purpose: no database, no imports from the registry (the registry
 * is large and this file is read by a route), so it costs nothing to serve.
 */

export type PartnerRecipeStep = {
  /** A tool name from PARTNER_MCP_TOOLS. */
  tool: string
  /** Why this call, at this point. */
  why: string
  /** What must be known, or asked of the partner, before calling it. */
  needs?: string[]
  /** Skip the step unless this is true. */
  only_if?: string
  /** True when the call changes something. */
  writes?: boolean
  /**
   * What to show the partner, and get a yes for, before calling. Set on every
   * step that messages someone, spends money or moves stock.
   */
  confirm_with_partner?: string
}

export type PartnerRecipe = {
  /** Slug used with `get_recipe`. */
  name: string
  title: string
  when_to_use: string
  before_you_start: string[]
  steps: PartnerRecipeStep[]
  done_when: string
}

export type PartnerRecipeSummary = Pick<
  PartnerRecipe,
  "name" | "title" | "when_to_use"
>

export const PARTNER_RECIPES: PartnerRecipe[] = [
  {
    name: "get_a_design_made",
    title: "Get one of my designs made by other makers",
    when_to_use:
      "The partner owns a design and wants other makers to make it: pick the fabric, ask makers for a price stage by stage, choose a maker, and get material to them.",
    before_you_start: [
      "This is for partners on the producer plan. If search_makers answers producer:false, stop and tell the partner.",
      "Know which design it is, how many pieces, and which kinds of work it needs, in order (for example stitching, then hand embroidery).",
      "Asking makers for a price sends them a message at once. It cannot be taken back, so agree the wording with the partner first.",
    ],
    steps: [
      {
        tool: "list_designs",
        why: "Find the design the partner means.",
        needs: ["The design's name, or enough words to search for it."],
      },
      {
        tool: "get_design",
        why: "Read the design's details so the ask to makers matches it.",
        needs: ["The design id from list_designs."],
      },
      {
        tool: "list_jyt_materials",
        why: "See which JYT fabric is on offer, its price, how much is free and the smallest amount that can be taken.",
        only_if: "The partner wants to use fabric from JYT.",
      },
      {
        tool: "attach_jyt_material",
        why: "Set aside the JYT fabric for this design.",
        only_if: "The partner wants to use fabric from JYT.",
        needs: [
          "Which fabric (from list_jyt_materials).",
          "The real amount the job needs, in the fabric's own unit. Ask the partner. Do not just use the smallest amount allowed.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the fabric, the amount and the price. Say that this holds the fabric for a few days and opens a bill to pay, unless their account takes fabric on account.",
      },
      {
        tool: "search_makers",
        why: "Find makers who do the first kind of work, with their own rates and sample photos.",
        needs: ["The kind of work (technique), and the number of pieces."],
      },
      {
        tool: "get_maker",
        why: "Look at one maker's rates and samples before asking them.",
        needs: ["A maker id from search_makers."],
      },
      {
        tool: "create_estimate_request",
        why: "Ask up to 5 makers for a price for the first stage of the work.",
        needs: [
          "The design id and the maker ids.",
          "The kind of work and the number of pieces. These two cannot be changed later.",
          "As much as is known about material, size, the look, how intricate it is and the finishes. A bare ask gets a guessed price.",
        ],
        writes: true,
        confirm_with_partner:
          "Show exactly what will be asked and which makers will get it. Say that each maker gets a notification and a WhatsApp message at once, and that it cannot be recalled.",
      },
      {
        tool: "create_estimate_request",
        why: "Ask makers for a price for the next stage. Give after_request_id, the id of the earlier stage's request, so this maker's job waits for the earlier maker's pieces. Repeat for each later stage.",
        only_if: "The work has more than one stage.",
        needs: [
          "The request id of the earlier stage.",
          "The kind of work and the number of pieces for this stage, and the makers to ask.",
        ],
        writes: true,
        confirm_with_partner:
          "Show exactly what will be asked, which makers will get it, and which stage it comes after. Say that the makers are messaged at once and it cannot be recalled.",
      },
      {
        tool: "list_estimate_requests",
        why: "Read the plan back and see which makers have sent a price. Makers answer in their own time, so this may need checking again later.",
        needs: ["The design id."],
      },
      {
        tool: "accept_estimate",
        why: "Take one maker's price for a stage. Do this once for each stage.",
        needs: [
          "The request id and the id of the maker's estimate (from list_estimate_requests).",
          "Whether the partner pays a deposit now (50% unless they say otherwise) or all of it now.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the maker, their price and how the partner will pay. Say that this commits them to that price and opens a bill they pay JYT, and that the maker gets the job once the money is in.",
      },
      {
        tool: "list_estimate_requests",
        why: "Read back the accepted estimate, the bill and the job for each stage. The job only reaches the maker once the money is in.",
      },
      {
        tool: "set_jyt_material_maker",
        why: "Name the maker the JYT fabric goes to. If the fabric is paid for or on account, a transfer to that maker's warehouse starts at once.",
        only_if: "JYT fabric was set aside for this design and no maker is named on it yet.",
        needs: [
          "The fabric line id (from list_design_jyt_materials) and the maker's partner id.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the fabric line and the maker. Say that this starts moving the fabric to that maker, and that the maker cannot be changed here afterwards.",
      },
      {
        tool: "send_material_to_maker",
        why: "Send the partner's own material from their warehouse to the maker working the job.",
        only_if: "The partner is supplying their own material, and that material is already on the design.",
        needs: [
          "The maker's job id (from list_estimate_requests), the material and how much.",
          "Whether to book our courier or hand it over themselves.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the material, the amount, the maker, and courier or hand delivery. Say that this moves their stock and can book a real courier pickup.",
      },
      {
        tool: "get_run_stage",
        why: "Follow a stage: what it is waiting on, what is on its way in, and which stage and maker come next.",
        needs: ["The job id of the stage."],
      },
    ],
    done_when:
      "Every stage has an accepted estimate, the bill for it is paid, the fabric or material is on its way to the maker, and get_run_stage shows nothing the partner still has to do.",
  },
  {
    name: "fix_a_sent_estimate_request",
    title: "Fix a price request I already sent to makers",
    when_to_use:
      "The partner sent makers a request for a price and left something out or got it wrong: the look, material, size, how intricate, finishes, the note or the photos.",
    before_you_start: [
      "This works only while no maker has sent a price on that request.",
      "The kind of work and the number of pieces cannot be changed. For those, send a new request with create_estimate_request.",
    ],
    steps: [
      {
        tool: "list_estimate_requests",
        why: "Find the request, see what was asked, and check that no maker has sent a price yet.",
        needs: ["The design id."],
      },
      {
        tool: "amend_estimate_request",
        why: "Fill in or correct the details. A field left out stays as it was.",
        needs: [
          "The request id.",
          "The new details, in the partner's own words.",
        ],
        writes: true,
        confirm_with_partner:
          "Show what will change. Say that each maker asked gets a notice in the app that the ask changed.",
      },
      {
        tool: "list_estimate_requests",
        why: "Read the request back and check the change is there.",
      },
    ],
    done_when:
      "list_estimate_requests shows the request with the corrected details.",
  },
  {
    name: "change_fabric_amount",
    title: "Change how much JYT fabric is set aside for a design",
    when_to_use:
      "The partner set aside JYT fabric for a design and the amount is wrong.",
    before_you_start: [
      "An amount cannot be edited. The line is taken back and the fabric is set aside again with the right amount.",
      "Taking a line back is refused once the fabric has been cut or the line is closed.",
    ],
    steps: [
      {
        tool: "list_design_jyt_materials",
        why: "Find the fabric line, its amount, its status and whether it is paid.",
        needs: ["The design id."],
      },
      {
        tool: "take_back_jyt_material",
        why: "Remove the line with the wrong amount and release the fabric.",
        needs: ["The fabric line id."],
        writes: true,
        confirm_with_partner:
          "Show the fabric line that will be removed. Say that the fabric is released, and that if it was paid the amount is credited on the bill.",
      },
      {
        tool: "attach_jyt_material",
        why: "Set the same fabric aside again with the right amount.",
        needs: [
          "The fabric id and the new amount, in the fabric's own unit. It must be at least the fabric's smallest amount and not more than is free.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the fabric, the new amount and the price. Say that this holds the fabric again and opens a bill to pay, unless their account takes fabric on account.",
      },
      {
        tool: "list_design_jyt_materials",
        why: "Read it back and check the new amount and the bill.",
      },
    ],
    done_when:
      "list_design_jyt_materials shows one line for that fabric with the right amount.",
  },
  {
    name: "answer_a_can_you_make_this_question",
    title: "Answer a designer who asked if I can make something",
    when_to_use:
      "The partner was asked whether they can make a design, and wants to answer the questions and send their reply.",
    before_you_start: [
      "Ask the partner each question. Never make up an answer, a price or a number of days for them.",
      "Nothing reaches the designer until the last step.",
    ],
    steps: [
      {
        tool: "list_design_inquiries",
        why: "Find what the partner has been asked and which are still open.",
      },
      {
        tool: "get_design_inquiry",
        why: "Read the design, its photos and every question. The questions cannot be guessed.",
        needs: ["The inquiry id."],
      },
      {
        tool: "list_capability_samples",
        why: "Look for a photo of something the partner already made that answers a question, before asking for a new photo.",
        only_if: "A question asks for a photo.",
      },
      {
        tool: "answer_design_inquiry",
        why: "Save the partner's answers as they give them, a few questions at a time. This saves only. The designer does not see it yet.",
        needs: ["The partner's own answer to each question."],
        writes: true,
      },
      {
        tool: "submit_design_inquiry",
        why: "Send the reply to the designer: can make, cannot make, or can make with changes.",
        needs: [
          "The partner's own verdict.",
          "If they want to give them: the number of days, a rough price and a closing note.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the verdict and everything that will be sent. Say that this is what the designer reads.",
      },
    ],
    done_when:
      "list_design_inquiries shows the inquiry as answered.",
  },
  {
    name: "pass_work_to_the_next_stage",
    title: "Count in what arrived for a job and send the pieces on",
    when_to_use:
      "A job is done in stages by different makers. The partner needs to count in material or pieces that arrived for their stage, or send their finished pieces to the next maker.",
    before_you_start: [
      "Only jobs that came from an accepted estimate have stages.",
      "A count cannot be taken back. Ask the partner what they actually counted. A courier's 'Delivered' is not a count.",
    ],
    steps: [
      {
        tool: "list_production_runs",
        why: "Find the job.",
      },
      {
        tool: "get_run_stage",
        why: "See what the stage is waiting on, what is on its way in, what was already sent on, and who the next maker is.",
        needs: ["The job id."],
      },
      {
        tool: "confirm_material_received",
        why: "Count in material that was sent for this job.",
        only_if: "get_run_stage shows material on its way in and it has arrived.",
        needs: [
          "The transfer id (from get_run_stage).",
          "What the partner counted, if it is not everything that was sent.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the material and the count. Say that this puts the stock in the maker's warehouse and sets it aside for this job.",
      },
      {
        tool: "confirm_pieces_received",
        why: "Count in the pieces that came from the earlier stage.",
        only_if: "get_run_stage shows pieces on their way in and they have arrived.",
        needs: [
          "The transfer id (from get_run_stage).",
          "What the partner counted, if it is not everything that was sent.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the count. Say that it cannot be taken back and that it can start this stage's job.",
      },
      {
        tool: "send_pieces_to_next_stage",
        why: "Send this stage's finished pieces to the next maker. They always go to that maker's own warehouse.",
        only_if: "This stage's pieces are finished and get_run_stage shows a next stage.",
        needs: [
          "How many pieces, if not the whole job.",
          "Whether to book our courier (then also the parcel weight and size) or hand them over.",
        ],
        writes: true,
        confirm_with_partner:
          "Show how many pieces, the next maker, and courier or hand delivery. Say that this tells the next maker and can book a real courier pickup.",
      },
      {
        tool: "get_run_stage",
        why: "Read the stage back and check the count or the hand-on is there.",
      },
    ],
    done_when:
      "get_run_stage shows what arrived as counted in, or the pieces as sent on to the next maker.",
  },
]

/** Names, titles and when to use each: enough to pick one. */
export const listPartnerRecipes = (): PartnerRecipeSummary[] =>
  PARTNER_RECIPES.map(({ name, title, when_to_use }) => ({
    name,
    title,
    when_to_use,
  }))

/** One recipe in full, or undefined for a name that is not there. */
export const getPartnerRecipe = (name: string): PartnerRecipe | undefined =>
  PARTNER_RECIPES.find((r) => r.name === name)
