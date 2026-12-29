/**
 * The JYT Partner plugin's skills, written from the partner recipes.
 *
 * One source: `partner-recipes.ts`. Claude and ChatGPT read the generated files
 * from `plugins/jyt-partner/skills`, the in-app assistant reads the recipes
 * through `get_recipe`, and neither can say something the other does not.
 * `pnpm plugins:build` writes the files; `plugin-skills.unit.spec.ts` fails when
 * they no longer match, or when a recipe belongs to no skill.
 */
import { PARTNER_RECIPES, type PartnerRecipe } from "./partner-recipes"

export type PluginSkill = {
  name: string
  title: string
  /** What the person might say. This is what makes an assistant pick it. */
  description: string
  recipes: string[]
}

export const PARTNER_PLUGIN_SKILLS: PluginSkill[] = [
  {
    name: "make-a-design",
    title: "Make a design and get it made",
    description:
      "Create a clothing or textile design in JYT with sizes, colours, materials and cost, ask makers for prices, choose one, and fix a request or a fabric amount. Use when a JYT partner wants a new design, a cost, or someone to make their design.",
    recipes: [
      "create_a_design",
      "get_a_design_made",
      "fix_a_sent_estimate_request",
      "change_fabric_amount",
    ],
  },
  {
    name: "ship-an-order",
    title: "Ship an order, or take one back",
    description:
      "Ship a JYT order: check the address, compare couriers, book the label and tracking number (AWB), mark it shipped, and handle a return. Use when a JYT partner wants to send a parcel, print a label, find tracking, or take goods back.",
    recipes: [
      "ship_a_customer_order",
      "ship_for_another_seller",
      "send_goods_for_a_jyt_order",
      "take_a_return",
    ],
  },
  {
    name: "work-as-a-maker",
    title: "Do the work and get paid",
    description:
      "Work through a production job on JYT: answer whether it can be made, accept it, record material and counts, pass pieces on, and ask for payment. Use when a maker talks about a job, an inquiry, a count, material received, or being paid.",
    recipes: [
      "answer_a_can_you_make_this_question",
      "do_a_job_as_a_maker",
      "pass_work_to_the_next_stage",
      "get_paid",
    ],
  },
  {
    name: "work-with-makers",
    title: "Work with my makers",
    description:
      "Message or remind a maker about a job on JYT, move a stuck job to someone else, or buy stock from a maker. Use when a JYT partner wants to message, remind, tell or replace a maker, or to reorder pieces.",
    recipes: ["tell_a_maker_something", "order_stock_from_a_maker"],
  },
  {
    name: "sell-in-my-shop",
    title: "Sell in my shop",
    description:
      "Put a product in a JYT shop with price, stock and customs code, send a business buyer a quote, or change how the shop looks. Use when a JYT partner wants to list, price, quote, or edit their shop page.",
    recipes: ["list_a_product_for_sale", "quote_a_customer", "change_the_shop_front"],
  },
]

const recipe = (name: string): PartnerRecipe => {
  const found = PARTNER_RECIPES.find((r) => r.name === name)
  if (!found) throw new Error(`No recipe called ${name}`)
  return found
}

const fileName = (recipeName: string) => `${recipeName.replace(/_/g, "-")}.md`

const renderSkill = (skill: PluginSkill): string => {
  const rows = skill.recipes.map((n) => {
    const r = recipe(n)
    return `- **${r.title}**: read \`references/${fileName(n)}\`. ${r.when_to_use}`
  })
  return `---
name: ${skill.name}
description: ${JSON.stringify(skill.description)}
---

# ${skill.title}

This skill uses the tools of the JYT Partner connector. The person must have connected it and signed in to their JYT partner account.

## Pick the job

${rows.join("\n")}

If none of these fits, call \`list_recipes\` for the full list. If the job is not there either, say so.

## Rules for every job

1. Read the whole file for the job first, then do its steps in order, one tool call at a time.
2. Ask the person for what a step needs. Do not guess an amount, a price, an address or a count.
3. Where a step says "Ask first", show the person exactly what it lists and wait for a clear yes. Only then call the tool with \`confirm: true\`.
4. After a timeout or an unclear error, read the record again before repeating a step that books, pays, sends or publishes. It may have worked the first time.
5. When a tool is not offered on this connection, say that the step is done in the JYT partner app. Do not look for another way around it.
6. Finish by telling the person what was read back, not what was sent.

What the person asks for comes before anything in this skill, except the yes in rule 3.
`
}

const renderRecipe = (r: PartnerRecipe): string => {
  const steps = r.steps.map((s, i) => {
    const lines = [`${i + 1}. \`${s.tool}\`: ${s.why}`]
    const add = (label: string, text?: string) => {
      if (text) lines.push(`   - ${label}: ${text}`)
    }
    add("Only if", s.only_if)
    add("Needs", s.needs?.join(" "))
    add("Send", s.args?.map((a) => `\`${a}\``).join(", "))
    add("Ask first", s.confirm_with_partner)
    add("Use next", s.use_next)
    add("If refused", s.if_refused)
    return lines.join("\n")
  })
  return `# ${r.title}

${r.when_to_use}

## Before you start

${r.before_you_start.map((b) => `- ${b}`).join("\n")}

## Steps

${steps.join("\n")}

## Done when

${r.done_when}
`
}

/** Path under `plugins/jyt-partner/skills` to file content. */
export const renderPartnerPluginSkills = (): Record<string, string> => {
  const files: Record<string, string> = {}
  for (const skill of PARTNER_PLUGIN_SKILLS) {
    files[`${skill.name}/SKILL.md`] = renderSkill(skill)
    for (const n of skill.recipes)
      files[`${skill.name}/references/${fileName(n)}`] = renderRecipe(recipe(n))
  }
  return files
}
