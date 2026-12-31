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
 *    `confirm_with_partner`. The spec checks that too, and the same for a
 *    write that messages someone, books a courier or publishes, whatever its
 *    row says (`annotations.ts` lists those).
 *  - The JYT Partner plugin's skills (`plugins/jyt-partner`) are generated from
 *    this file. After editing it run `pnpm plugins:build` in apps/backend.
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
  /** The arguments this step sends. The spec checks each is one the tool takes. */
  args?: string[]
  /** Which value in the answer a later step needs. */
  use_next?: string
  /** What to do when the call is refused. */
  if_refused?: string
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
        tool: "get_finished_design_price",
        why: "Read one price for the finished design with each maker: fabric and making together, the price per piece, and what is due now.",
        needs: ["The design id."],
      },
      {
        tool: "accept_estimate",
        why: "Take one maker's price for a stage. Do this once for each stage. For the first stage, the design's unpaid fabric can go on the same bill, so there is one payment.",
        needs: [
          "The request id and the id of the maker's estimate (from list_estimate_requests).",
          "Whether to pay for the fabric on the same bill, and the ids of that fabric (from get_finished_design_price).",
          "Whether the partner pays a deposit now (50% unless they say otherwise) or all of it now.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the maker, their price and how the partner will pay. Say that this commits them to that price and opens a bill they pay JYT, and that the maker gets the job once the money is in. With fabric on the bill, say that all of the fabric is due now, and that fabric from another partner goes straight to this maker.",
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
  {
    name: "create_a_design",
    title: "Make a new design, from the idea to what it costs",
    when_to_use:
      "The partner has an idea or photos and wants it as a design with sizes, colours, materials and a cost. For getting it made by others afterwards, follow get_a_design_made.",
    before_you_start: [
      "Ask what it is, what it is made of, the sizes and the colours. Leave out what the partner does not know yet. Never make up a measurement.",
      "Photos must be uploaded in the partner app first (Media). This connection cannot upload a file.",
      "Nobody is messaged by this recipe. The design stays the partner's own.",
    ],
    steps: [
      {
        tool: "list_designs",
        why: "Check the partner has not already made this design.",
        args: ["q"],
        needs: ["Words from the design's name."],
      },
      {
        tool: "create_design",
        why: "Save the design with everything known so far.",
        args: [
          "name",
          "description",
          "product_type",
          "size_sets",
          "colors",
          "designer_notes",
        ],
        needs: [
          "A name, and what it is (stole, saree, kurta).",
          "Each size with its measurements, and each colour, if the partner knows them.",
        ],
        writes: true,
        use_next: "`design.id` is the designId in every step below.",
        if_refused:
          "Read which field it names, ask the partner for that one thing, and send it again.",
      },
      {
        tool: "list_media",
        why: "Find the partner's uploaded photos.",
        args: ["q", "file_type"],
        only_if: "The partner has photos.",
        use_next: "The id of each file is the `id` for attach_media.",
      },
      {
        tool: "attach_media",
        why: "Put one photo on the design. Repeat for each. Mark one as the main picture.",
        args: ["id", "target_type", "target_id", "is_thumbnail"],
        only_if: "The partner has photos.",
        needs: ["target_type is 'design' and target_id is the design id."],
        writes: true,
      },
      {
        tool: "list_raw_materials",
        why: "Look for each material by name.",
        args: ["q"],
        needs: ["What it is made of."],
        use_next: "The inventory item id is `inventory_item_id` in the next step.",
      },
      {
        tool: "add_design_material",
        why: "Put one material on the design with the amount ONE piece needs. Repeat for each. If it is not in the list, send it as a new `material` instead.",
        args: ["designId", "inventory_item_id", "material", "planned_quantity"],
        needs: [
          "The amount for one piece, in the material's own unit.",
          "For a new material: its name, unit and what the partner pays for it.",
        ],
        writes: true,
        if_refused:
          "A material that belongs to someone else is refused. Add it as a new material the partner holds.",
      },
      {
        tool: "recalculate_design_cost",
        why: "Work out what one piece costs.",
        args: ["designId", "production_cost"],
        needs: ["What the work costs for one piece, if the partner knows it."],
        writes: true,
      },
      {
        tool: "get_design_cost",
        why: "Read the cost back: material, work and the total. An empty cost means a material has no checked price yet. Say so, and never read it as free.",
        args: ["designId"],
      },
      {
        tool: "get_design",
        why: "Read the whole design back to the partner: sizes, colours, photos.",
        args: ["designId"],
      },
    ],
    done_when:
      "get_design shows the name, sizes, colours and photos the partner gave, and they have seen the cost. To have it made, go on with get_a_design_made.",
  },
  {
    name: "ship_a_customer_order",
    title: "Ship a customer's order",
    when_to_use:
      "A customer bought from the partner's store and the parcel is ready: check the address, choose a courier, get the label, and tell the customer it is on its way.",
    before_you_start: [
      "Have the PACKED parcel weighed. Couriers charge by weight, and a wrong weight is billed again later.",
      "Do not call create_order_fulfillment first. book_order_label makes the fulfilment itself, and doing both can book two parcels.",
      "Booking twice costs twice. After any error or timeout read the order again before trying again.",
      "For an order another seller took and the partner only ships, use list_seller_shipments, not this recipe.",
    ],
    steps: [
      {
        tool: "get_order",
        why: "Check what is being sent, that it is paid, and the address: name, phone, street, city, PIN and country. Stop if a fulfilment that is not cancelled already has a tracking number.",
        args: ["id"],
        needs: ["The order. list_orders finds it by number or name."],
        use_next: "`order.id` is the id in every step below.",
      },
      {
        tool: "list_missing_hs_codes",
        why: "See whether an item in this order has no customs (HS) code.",
        args: ["id"],
        only_if: "The parcel goes to another country.",
        needs: ["The store id, from list_stores."],
      },
      {
        tool: "bulk_set_hs_codes",
        why: "Save the missing codes at the level the list suggests.",
        args: ["id", "assignments"],
        only_if: "An item in this order has no HS code.",
        needs: ["The code for each item. Propose one, and let the partner decide."],
        writes: true,
        confirm_with_partner:
          "Show each item and its code. Say that the code is printed on customs papers and a wrong one can hold the parcel.",
      },
      {
        tool: "list_order_courier_rates",
        why: "Get each courier's price and days for this parcel.",
        args: ["id", "weight_grams", "length_cm", "width_cm", "height_cm"],
        needs: ["The packed weight in grams, and the box size if known."],
        use_next: "The chosen courier's id is `preferred_courier_id` in the next step.",
        if_refused:
          "It names what is missing, usually a pickup address or a PIN. Fix that first.",
      },
      {
        tool: "book_order_label",
        why: "Book the courier and get the label and tracking number.",
        args: ["id", "preferred_courier_id", "weight_grams", "dimensions_cm"],
        needs: ["The courier the partner chose, with the same weight as the prices."],
        writes: true,
        confirm_with_partner:
          "Show the courier, the price, the weight, and the name and address it goes to. Say that this books a real parcel and costs that amount.",
        use_next:
          "`shiprocket_label.fulfillment_id` is the fulfillmentId below. Give the partner `label_url` to print.",
        if_refused:
          "Nothing was booked when it says so in words: fix what it names. On a timeout or an unclear error, call get_order first and book again only if there is no tracking number.",
      },
      {
        tool: "book_order_pickup",
        why: "Ask the courier to collect it.",
        args: ["id", "fulfillmentId", "pickup_date", "pickup_time"],
        only_if: "The partner is not dropping it off and wants a pickup time.",
        needs: ["The day and time."],
        writes: true,
        confirm_with_partner: "Show the day, the time and the pickup address.",
      },
      {
        tool: "create_fulfillment_shipment",
        why: "Mark the order shipped. This is what emails the customer the tracking link.",
        args: ["id", "fulfillmentId", "no_notification"],
        needs: ["The parcel is packed and labelled."],
        writes: true,
        confirm_with_partner:
          "Show the tracking number and the customer's email. Say that the customer is emailed now.",
      },
      {
        tool: "get_fulfillment_tracking",
        why: "Read the tracking number and link back.",
        args: ["id", "fulfillmentId"],
      },
    ],
    done_when:
      "get_order shows the order as shipped with one tracking number, and the partner has the label.",
  },
  {
    name: "send_goods_for_a_jyt_order",
    title: "Send goods for a JYT order, with a label",
    when_to_use:
      "JYT (or a maker through JYT) ordered goods from the partner, and they are ready to send: record what is going, and book the courier.",
    before_you_start: [
      "Count what is packed. It may be less than was ordered.",
      "One courier booking at a time. A second one is refused while the first is not picked up.",
      "Sending is not being paid. Payment follows what the receiver counts. See get_paid.",
    ],
    steps: [
      {
        tool: "get_inventory_order",
        why: "Check the order: its lines, amounts, where it goes, its status, and any courier already booked.",
        args: ["orderId"],
        needs: ["The order. list_inventory_orders finds it."],
        use_next: "`id` is the orderId below. Each line's id is used in complete_inventory_order.",
      },
      {
        tool: "start_inventory_order",
        why: "Say the partner has taken the order on. A courier cannot be booked before that.",
        args: ["orderId"],
        only_if: "It has not been started yet.",
        writes: true,
      },
      {
        tool: "get_inventory_order_shiprocket_rates",
        why: "Get courier prices for the packed weight.",
        args: ["orderId", "weight_grams", "length", "breadth", "height"],
        needs: ["The packed weight in grams, and the box size."],
        use_next: "The chosen courier's id is `preferred_courier_id` in the next step.",
        if_refused:
          "If it says the source location has no PIN code, the place the goods leave from has no full address. The partner completes it in the app, or asks JYT to set it.",
      },
      {
        tool: "create_inventory_order_shipment",
        why: "Book the courier and get the label and tracking number.",
        args: [
          "orderId",
          "preferred_courier_id",
          "weight_grams",
          "dimensions_cm",
          "pickup_date",
          "pickup_time",
          "declared_value",
          "eway_bill",
        ],
        needs: [
          "The chosen courier, weight and box size.",
          "The value of the goods in the parcel. Above 50,000 rupees a GST e-way bill number is needed.",
        ],
        writes: true,
        confirm_with_partner:
          "Show the courier, price, weight, pickup address and where it goes. Say that this books a real pickup.",
        if_refused:
          "If it says a booking is already open, use that one. If it says the order is not in progress, start it first. After a timeout read get_inventory_order before trying again.",
      },
      {
        tool: "complete_inventory_order",
        why: "Record how much of each line was sent.",
        args: ["orderId", "lines", "tracking_number"],
        needs: ["The amount packed for each line, as counted."],
        writes: true,
        confirm_with_partner:
          "Show the amount for each line. Say that JYT counts the goods when they arrive, and that count is what gets paid.",
      },
      {
        tool: "get_inventory_order",
        why: "Read it back: the status, the tracking number and the label.",
        args: ["orderId"],
      },
    ],
    done_when:
      "get_inventory_order shows the shipment with its tracking number, and the amounts sent on each line.",
  },
  {
    name: "ship_for_another_seller",
    title: "Ship an order another seller took",
    when_to_use:
      "Another seller's store sold something the partner makes, and the partner sends it straight to the buyer.",
    before_you_start: [
      "Read who pays for the work first. When the seller pays the partner directly, book the label only after the money has arrived.",
      "Weigh the packed parcel.",
    ],
    steps: [
      {
        tool: "list_seller_shipments",
        why: "Find the order, its items, where it goes, what the partner earns and who pays.",
        use_next: "The order's id is the orderId below.",
      },
      {
        tool: "accept_seller_shipment",
        why: "Tell the seller the partner will pack it.",
        args: ["orderId"],
        only_if: "Its status is new.",
        writes: true,
        confirm_with_partner: "Show the items and the pay. Say that the seller sees it as accepted.",
      },
      {
        tool: "book_seller_shipment_label",
        why: "Book the courier and get the label.",
        args: ["orderId", "carrier", "weight_grams", "dimensions_cm"],
        only_if: "`can_book` is true.",
        needs: ["The packed weight, and the courier.", "If the seller pays directly: that the money has arrived in full."],
        writes: true,
        confirm_with_partner:
          "Show the courier, the weight and the buyer's address. If the seller pays directly, ask: have you been paid in full? Booking tells the seller and JYT that you have.",
        if_refused:
          "If the seller's balance does not cover the courier, nothing was booked. The seller has to top up.",
      },
      {
        tool: "get_seller_shipment",
        why: "Read the label and tracking number back.",
        args: ["orderId"],
      },
    ],
    done_when: "get_seller_shipment shows a label and a tracking number.",
  },
  {
    name: "tell_a_maker_something",
    title: "Tell a maker something about a job",
    when_to_use:
      "The partner wants to write to or remind a maker, or wants them to know something: a corrected detail, fabric or pieces on the way, or that a stuck job is moving to someone else.",
    before_you_start: [
      "Some news has its own step: a corrected ask, material or pieces on the way, or a job moving to someone else. That step tells the maker by itself, so do not also send a message.",
      "Anything else is a message or a reminder in the partner's own words. A message changes nothing on the job: not the date, the price or the pieces.",
      "Do only the one step that fits the news.",
      "The words the maker reads are the ones in the step. Show them to the partner first.",
    ],
    steps: [
      {
        tool: "list_estimate_requests",
        why: "Find the design's jobs, who has each one, and whether a price is still being asked for.",
        args: ["designId"],
        needs: ["The design, from list_designs."],
        use_next: "The request id and the job (run) id are used below.",
      },
      {
        tool: "list_work_messages",
        why: "Read what was already said, and whether a message or a reminder can go now.",
        args: ["about_type", "about_id"],
        only_if: "The partner wants to send a message or a reminder.",
        needs: ["about_type `production_run` with the job id, `design_inquiry` with the request id, or `maker_order` with a stock order id from list_maker_stock_orders."],
        use_next: "`can_message` and `can_remind` say if it can go, and why not.",
      },
      {
        tool: "message_maker",
        why: "Send the message or the reminder.",
        args: ["about_type", "about_id", "kind", "text"],
        only_if: "No other step here fits the news.",
        needs: ["The words. Offer a short draft in the maker's language, with the design name and one clear question."],
        writes: true,
        confirm_with_partner:
          "Show the maker's name, the design or order, and the exact text. Say that it goes at once and cannot be recalled. Ask again for every message.",
        if_refused:
          "It says why: the job has ended, today's limit is reached, JYT paused reminders, or the text has a link, a phone number or a payment id. Do not reword it to get around that.",
        use_next: "Tell the partner `delivery.summary` as it is. Do not say it was delivered or read.",
      },
      {
        tool: "amend_estimate_request",
        why: "The details of the ask were wrong or incomplete.",
        only_if: "No maker has sent a price on it yet.",
        needs: ["The request id and the corrected details."],
        writes: true,
        confirm_with_partner:
          "Show what will change. Say that each maker asked gets a notice that the ask changed.",
      },
      {
        tool: "send_material_to_maker",
        why: "The partner's own material is going to the maker. The maker is told it is on its way.",
        only_if: "The partner is sending their own material for the job.",
        needs: ["The job id, the material, how much, and courier or by hand."],
        writes: true,
        confirm_with_partner:
          "Show the material, the amount and the maker. Say that this moves stock and can book a real courier.",
      },
      {
        tool: "send_pieces_to_next_stage",
        why: "Finished pieces are going to the next maker. That maker is told.",
        only_if: "The partner made a stage and its pieces are finished.",
        needs: ["The job id, how many pieces, and courier or by hand."],
        writes: true,
        confirm_with_partner:
          "Show the pieces and the next maker. Say that the maker is told and a real courier can be booked.",
      },
      {
        tool: "swap_job_maker",
        why: "The job has not moved for 10 days and the partner wants someone else to finish it. Both makers are told.",
        args: ["id", "new_maker_id", "reason"],
        only_if: "The maker has made no progress for 10 days.",
        needs: ["The job id, the new maker's id (from search_makers), and the reason."],
        writes: true,
        confirm_with_partner:
          "Show the old maker, the new maker and the reason. Say that both are messaged, and the first maker keeps the pay for pieces already made.",
        if_refused: "It says how long is left before a job can be moved.",
      },
      {
        tool: "list_estimate_requests",
        why: "Read the job back and check the change is there.",
        args: ["designId"],
      },
    ],
    done_when:
      "The one step that fits was done and shows on the job or in list_work_messages, or the partner was told plainly that nothing was sent.",
  },
  {
    name: "do_a_job_as_a_maker",
    title: "Do a job I was given, from yes to finished",
    when_to_use:
      "The partner was given a job (a production run) and wants to accept it, record the material used, and close it with the count and the price.",
    before_you_start: [
      "The counts come from the partner. Never fill in the ordered number as the made number.",
      "Closing a job cannot be undone.",
    ],
    steps: [
      {
        tool: "get_production_run",
        why: "Read the job: what, how many, by when, at what price, and which materials it may use.",
        args: ["id"],
        needs: ["The job. list_production_runs finds it."],
        use_next: "`id` is the job id below. Material ids are used in log_production_run_consumption.",
      },
      {
        tool: "accept_production_run",
        why: "Take the job.",
        args: ["id"],
        only_if: "It is waiting for an answer. If the partner does not want it, use decline_production_run instead.",
        writes: true,
        confirm_with_partner: "Show the design, the pieces, the price and the date. Say that this is a promise to make it.",
      },
      {
        tool: "start_production_run",
        why: "Say that work has begun.",
        args: ["id"],
        only_if: "Work has begun and it is not marked started.",
        writes: true,
        if_refused: "It says what the job is waiting for, for example material that has not been counted in.",
      },
      {
        tool: "log_production_run_consumption",
        why: "Record each material used.",
        args: ["id", "inventoryItemId", "quantity", "unitOfMeasure"],
        only_if: "Material was used.",
        needs: ["The real amount used, wastage included."],
        writes: true,
        if_refused: "A material that is not on the job's list is refused. Use one that is.",
      },
      {
        tool: "finish_production_run",
        why: "Say that the making is done.",
        args: ["id"],
        only_if: "All the work is done.",
        writes: true,
      },
      {
        tool: "complete_production_run",
        why: "Close the job with the good pieces, the failed ones and the price.",
        args: [
          "id",
          "produced_quantity",
          "rejected_quantity",
          "rejection_reason",
          "partner_cost_estimate",
          "cost_type",
          "allow_shortfall",
          "notes",
          "produced_output",
        ],
        needs: [
          "How many good pieces, and how many failed and why.",
          "The price, and whether it is for one piece or for the whole job.",
          "For several sizes or colours: how many good pieces of each.",
        ],
        writes: true,
        confirm_with_partner:
          "Read back the good count, the failed count and the price, saying clearly 'per piece' or 'for the whole job'. Say that this closes the job for good.",
        if_refused:
          "If it says pieces are missing, ask the partner what happened to them. Only then send allow_shortfall with their reason in notes.",
      },
      {
        tool: "get_production_run",
        why: "Read the counts and the price back.",
        args: ["id"],
      },
    ],
    done_when:
      "get_production_run shows the job as completed with the counts the partner gave. To ask for the money, follow get_paid.",
  },
  {
    name: "get_paid",
    title: "Ask JYT to pay me",
    when_to_use:
      "The partner finished work or delivered goods and wants to be paid, or asks what they are still owed.",
    before_you_start: [
      "Goods can be claimed only up to what the receiver has counted in, not what was sent.",
      "One claim for each piece of work. Look at open claims first.",
      "This is a request. JYT checks it, then pays to the account already on file. Never ask for bank details here.",
    ],
    steps: [
      {
        tool: "list_payment_submissions",
        why: "See claims already made. JYT often prepares a Draft when a job completes, and that one should be sent, not a new one.",
        args: ["status", "limit"],
        use_next: "A Draft's id is the submissionId for submit_payment_submission.",
      },
      {
        tool: "submit_payment_submission",
        why: "Send the prepared claim.",
        args: ["submissionId", "notes"],
        only_if: "There is a Draft for this work. Then skip to the last step.",
        writes: true,
        confirm_with_partner: "Show what it is for and the amount.",
      },
      {
        tool: "list_payable_runs",
        why: "Find finished work that is not claimed yet, with what it is worth.",
        use_next:
          "`design_id` goes in design_ids, `run_id` in production_run_ids. When cost_type is 'total' send `amount` in cost_overrides. When it is 'per_unit' send unit_amount in unit_amounts and payable_quantity in quantities.",
      },
      {
        tool: "list_payable_inventory_orders",
        why: "Find delivered goods that are not claimed yet, with what was received and what remains.",
        use_next: "The order's id is `inventory_order_id` in inventory_order_lines.",
      },
      {
        tool: "create_payment_submission",
        why: "Ask for the money.",
        args: [
          "design_ids",
          "production_run_ids",
          "quantities",
          "unit_amounts",
          "cost_overrides",
          "inventory_order_lines",
          "notes",
        ],
        only_if: "There is something to claim and no Draft or open claim covers it.",
        writes: true,
        confirm_with_partner:
          "Show each line with its amount, and the total. Say that this goes to JYT to be checked and paid.",
        if_refused:
          "It says why: already claimed, more than was received, or the design is not approved yet. Tell the partner that reason. Do not send a different number to get past it.",
      },
      {
        tool: "get_payment_submission",
        why: "Read the claim back with its total and status.",
        args: ["submissionId"],
      },
    ],
    done_when:
      "get_payment_submission shows the claim as Pending with the amount the partner agreed.",
  },
  {
    name: "list_a_product_for_sale",
    title: "Put a product in my shop",
    when_to_use:
      "The partner wants to sell something in their store: name, photos, options, price, stock and customs code.",
    before_you_start: [
      "Ask for the price in each currency the store sells in. Never choose a price for the partner.",
      "A new product is a draft with no stock. Nothing is in the shop until the last write.",
    ],
    steps: [
      {
        tool: "list_stores",
        why: "Find the store, its currencies and its stock location.",
        use_next: "`id` is the store id below. `default_location_id` is the locationId for stock.",
      },
      {
        tool: "list_media",
        why: "Find the uploaded product photos.",
        args: ["q"],
        only_if: "The partner has photos.",
        use_next: "Use each file's address in the product's `images`.",
      },
      {
        tool: "create_product",
        why: "Save the product as a draft, with its options and a price for each variant.",
        args: ["store_id", "product"],
        needs: ["Title, description, the choices a buyer makes (size, colour), and a price for each."],
        writes: true,
        confirm_with_partner: "Show the title, the variants and every price with its currency.",
        use_next:
          "`product.id` is the productId below. Each variant's inventory item id is used for stock.",
        if_refused: "It names the field. Correct that one and send it again.",
      },
      {
        tool: "list_missing_hs_codes",
        why: "Find which level needs the customs (HS) code.",
        args: ["id"],
        only_if: "The store sells to other countries.",
        use_next: "Use its `suggested_target` in the next step.",
      },
      {
        tool: "bulk_set_hs_codes",
        why: "Save the HS code.",
        args: ["id", "assignments"],
        only_if: "The product has no HS code and the store sells to other countries.",
        writes: true,
        confirm_with_partner: "Show the code and what it covers. Say that it is printed on customs papers.",
      },
      {
        tool: "set_inventory_level",
        why: "Set how many are in stock. Repeat for each variant.",
        args: ["id", "locationId", "stocked_quantity"],
        needs: ["The real number on the shelf for each variant."],
        writes: true,
      },
      {
        tool: "get_store_product",
        why: "Read the draft back to the partner before buyers can see it.",
        args: ["id", "productId"],
      },
      {
        tool: "update_store_product",
        why: "Put it in the shop, by setting product.status to 'published'.",
        args: ["id", "productId", "product"],
        writes: true,
        confirm_with_partner: "Show the title, price and stock. Say that buyers can order it at once.",
      },
      {
        tool: "get_store_product",
        why: "Read it back: published, with the right price and stock.",
        args: ["id", "productId"],
      },
    ],
    done_when: "get_store_product shows it as published with the price the partner gave.",
  },
  {
    name: "take_a_return",
    title: "Take a return and refund the customer",
    when_to_use:
      "A customer is sending something back: open the return, count it when it arrives, and give the money back.",
    before_you_start: [
      "Money goes back last, after the goods are counted, unless the partner decides otherwise.",
      "JYT does not write to the customer about the return. The partner tells them where to send it.",
      "If refund_payment is not offered on this connection, stop before it and say the refund is made in the partner app, on the order.",
    ],
    steps: [
      {
        tool: "get_order",
        why: "Check what was bought, what was sent, and what was paid.",
        args: ["id"],
        needs: ["The order. list_orders finds it."],
        use_next: "Each item's id is used in `items`. The paid amount and the payment id are used for the refund.",
      },
      {
        tool: "list_returns",
        why: "Check that no return is open on this order already.",
        args: ["order_id"],
      },
      {
        tool: "create_return",
        why: "Open the return.",
        args: ["order_id", "description"],
        writes: true,
        confirm_with_partner: "Show the order and what is coming back.",
        use_next: "`return.id` is the id in the return steps below.",
      },
      {
        tool: "add_return_items",
        why: "Put the items and how many on it.",
        args: ["id", "items"],
        needs: ["Which items, and how many. Only what was sent can come back."],
        writes: true,
        if_refused: "Use cancel_return_request to drop the opened return, so the order is free again.",
      },
      {
        tool: "confirm_return",
        why: "Make the return, so the order expects the goods.",
        args: ["id"],
        writes: true,
        confirm_with_partner: "Show the items and the number of each.",
      },
      {
        tool: "start_return_receipt",
        why: "Open the count.",
        args: ["id"],
        only_if: "The goods have arrived. Until then stop here and come back later.",
        writes: true,
      },
      {
        tool: "add_received_return_items",
        why: "Record what came back and can be sold again.",
        args: ["id", "items"],
        only_if: "The goods have arrived.",
        needs: ["What the partner counted."],
        writes: true,
      },
      {
        tool: "confirm_return_receipt",
        why: "Finish the count. The pieces go back in stock and the order's total drops.",
        args: ["id"],
        only_if: "The goods have arrived.",
        writes: true,
        confirm_with_partner: "Show the count. Say that it goes back into stock.",
      },
      {
        tool: "get_order",
        why: "Read how much is now owed to the customer, and the payment id.",
        args: ["id"],
      },
      {
        tool: "refund_payment",
        why: "Give the money back.",
        args: ["id", "amount", "note"],
        needs: ["The payment id, and the exact amount."],
        writes: true,
        confirm_with_partner:
          "Show the customer, the exact amount with its currency, and the payment it goes back to. Say that it cannot be taken back.",
        if_refused:
          "Do not try again with another amount. Call get_order to see whether the money already went back.",
      },
    ],
    done_when:
      "get_return shows the goods as received, and get_order shows the refund the partner agreed to.",
  },
  {
    name: "quote_a_customer",
    title: "Send a customer a quote",
    when_to_use:
      "A business buyer wants a price for a number of pieces, delivered. The partner wants to send a quote the buyer can accept.",
    before_you_start: [
      "A quote is a promise. It fixes the prices and emails the buyer at once.",
      "Ask for the buyer's email, country and PIN or postal code. Delivery cannot be worked out without them.",
    ],
    steps: [
      {
        tool: "list_quotable_designs",
        why: "Find the item, and check that it can be quoted.",
        args: ["q"],
        needs: ["What the buyer wants, and how many."],
        use_next: "Use the design_id or the variant_id in `lines`.",
      },
      {
        tool: "check_quote_readiness",
        why: "Work out the price, the delivery and the tax without sending anything. It lists every problem at once.",
        args: [
          "lines",
          "destination_country_code",
          "destination_postal_code",
          "destination_city",
          "currency_code",
        ],
        if_refused: "Fix each problem it lists, then check again. Do not go on while one is left.",
      },
      {
        tool: "mint_quote",
        why: "Fix the prices and email the buyer.",
        args: [
          "buyer_email",
          "recipient_name",
          "recipient_company",
          "lines",
          "destination_country_code",
          "destination_postal_code",
          "destination_city",
          "currency_code",
          "deposit_pct",
          "ttl_days",
          "partner_note",
        ],
        needs: ["The buyer's email and name, the deposit, and how many days the quote stays open."],
        writes: true,
        confirm_with_partner:
          "Show the buyer's email, each line with its price, delivery, tax, the total, the deposit and the last day. Say that the buyer is emailed now.",
        use_next: "The quote's id is the id below.",
        if_refused: "Nothing was sent. Fix what it names.",
      },
      {
        tool: "get_quote",
        why: "Read the quote back, and later see whether the buyer opened or accepted it.",
        args: ["id"],
      },
    ],
    done_when:
      "get_quote shows the quote with the agreed total. If a mistake is found, use revoke_quote, with the partner's yes, before making a new one.",
  },
  {
    name: "order_stock_from_a_maker",
    title: "Buy stock from a maker",
    when_to_use:
      "The partner has an agreement with a maker and wants more pieces sent to their own address.",
    before_you_start: [
      "This works only for items the partner already has an agreement for. India only for now.",
      "It spends money: the maker's price for each piece, and the courier from the JYT balance.",
    ],
    steps: [
      {
        tool: "list_maker_stock_orders",
        why: "See what can be bought, the price for one piece, who pays the maker, and stock already on its way.",
        use_next: "An entry in `items` gives the item_id and unit_price.",
      },
      {
        tool: "get_jyt_balance",
        why: "Check that the balance covers it.",
      },
      {
        tool: "order_stock_from_maker",
        why: "Place the order.",
        args: ["item_id", "quantity", "to", "reference"],
        needs: ["How many, and the full address with a phone number."],
        writes: true,
        confirm_with_partner:
          "Show the item, how many, the price for one, the total, who pays the maker, and the address.",
        if_refused: "Nothing was ordered. Fix what it names.",
      },
      {
        tool: "list_maker_stock_orders",
        why: "Read the order back. 'awaiting_funds' means the maker has not been told yet. The partner has to top up in the partner app.",
      },
      {
        tool: "set_inventory_level",
        why: "Add the pieces to the partner's stock. It is not added by itself.",
        args: ["id", "locationId", "stocked_quantity"],
        only_if: "The pieces have arrived and the partner has counted them.",
        needs: ["The new total on the shelf, not only the pieces that came."],
        writes: true,
      },
    ],
    done_when:
      "list_maker_stock_orders shows the order, and the partner knows whether it is waiting for money.",
  },
  {
    name: "change_the_shop_front",
    title: "Change how my shop looks, safely",
    when_to_use:
      "The partner wants to change their shop's front page, header, footer, colours or words.",
    before_you_start: [
      "Every change is saved as a draft first. The live shop changes only in the publish step.",
      "One idea at a time. Small changes are easy to check and to undo.",
    ],
    steps: [
      {
        tool: "get_storefront_shell",
        why: "Read the shop as it is, with the id of every block.",
        use_next: "`latest_version` is based_on in the next step. Remember which version is live, to go back to.",
      },
      {
        tool: "describe_storefront_shell",
        why: "Read which blocks, settings and operations are allowed.",
        args: ["elements"],
      },
      {
        tool: "apply_storefront_shell_ops",
        why: "Try the change with preview: true. Nothing is saved.",
        args: ["based_on", "ops", "preview"],
        needs: ["What to change, in the partner's words."],
        writes: true,
        if_refused: "It names the operation and the field. Correct only that and send the whole list again.",
      },
      {
        tool: "apply_storefront_shell_ops",
        why: "Save the same change as a draft, without preview.",
        args: ["based_on", "ops", "note"],
        writes: true,
        use_next: "The new version number is `version` for the publish step.",
        if_refused: "If the shop changed in the meantime, read get_storefront_shell again and use its newest version.",
      },
      {
        tool: "publish_storefront_shell",
        why: "Make the draft the live shop.",
        args: ["version"],
        only_if: "The partner said to publish it.",
        writes: true,
        confirm_with_partner:
          "Say in plain words what changes, and name anything in `not_drawn_yet`. Say that every visitor sees it at once.",
      },
      {
        tool: "get_storefront_shell",
        why: "Read the live version back.",
      },
    ],
    done_when:
      "get_storefront_shell shows the new version as live, or as a draft if the partner chose to wait. To undo, use restore_storefront_shell_version with the earlier version, then publish again.",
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
