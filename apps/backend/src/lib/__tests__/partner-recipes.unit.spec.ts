import { PARTNER_MCP_TOOLS } from "../../api/partners/mcp/lib/registry"
import {
  PARTNER_RECIPES,
  getPartnerRecipe,
  listPartnerRecipes,
} from "../partner-recipes"

/**
 * A recipe is only words until a model follows it, so the two things that can
 * rot are checked against the registry itself: a step naming a tool that is
 * not there, and a step that messages / spends / moves stock without telling
 * the model to get the partner's yes.
 */
describe("partner recipes", () => {
  const toolsByName = new Map(PARTNER_MCP_TOOLS.map((t) => [t.name, t]))
  const steps = PARTNER_RECIPES.flatMap((r) =>
    r.steps.map((s, i) => ({ recipe: r.name, index: i, ...s }))
  )

  it("has recipes, each with steps", () => {
    expect(PARTNER_RECIPES.length).toBeGreaterThan(0)
    expect(steps.length).toBeGreaterThan(0)
    for (const r of PARTNER_RECIPES) {
      expect({ recipe: r.name, steps: r.steps.length > 0 }).toEqual({
        recipe: r.name,
        steps: true,
      })
    }
  })

  it("every step names a tool that exists in the partner registry", () => {
    const unknown = steps
      .filter((s) => !toolsByName.has(s.tool))
      .map((s) => `${s.recipe}[${s.index}] ${s.tool}`)
    expect(unknown).toEqual([])
  })

  it("every sensitive or DELETE step asks for the partner's yes", () => {
    const unconfirmed = steps
      .filter((s) => {
        const def = toolsByName.get(s.tool)
        return (
          !!def &&
          (def.sensitive === true || def.method === "DELETE") &&
          !s.confirm_with_partner?.trim()
        )
      })
      .map((s) => `${s.recipe}[${s.index}] ${s.tool}`)
    expect(unconfirmed).toEqual([])
  })

  it("marks `writes` exactly on the steps whose tool writes", () => {
    const wrong = steps
      .filter((s) => {
        const def = toolsByName.get(s.tool)
        return !!def && !!def.write !== !!s.writes
      })
      .map((s) => `${s.recipe}[${s.index}] ${s.tool}`)
    expect(wrong).toEqual([])
  })

  it("recipe names are unique slugs", () => {
    const names = PARTNER_RECIPES.map((r) => r.name)
    expect(new Set(names).size).toBe(names.length)
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_]*$/)
  })

  it("uses no em dashes (the words may be read out to a partner)", () => {
    expect(JSON.stringify(PARTNER_RECIPES)).not.toContain("—")
  })

  it("lists summaries only, and fetches one recipe by name", () => {
    const list = listPartnerRecipes()
    expect(list.map((r) => r.name)).toEqual(PARTNER_RECIPES.map((r) => r.name))
    expect(Object.keys(list[0]).sort()).toEqual(["name", "title", "when_to_use"])
    expect(getPartnerRecipe("get_a_design_made")?.steps.length).toBeGreaterThan(0)
  })

  it("returns undefined for a name that is not a recipe", () => {
    expect(getPartnerRecipe("no_such_recipe")).toBeUndefined()
  })
})
