import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { STORE_MCP_TOOLS } from "../../api/mcp/lib/registry"
import { PARTNER_RECIPES } from "../partner-recipes"
import { PARTNER_PLUGIN_SKILLS, renderPartnerPluginSkills } from "../plugin-skills"

/**
 * The two public plugins in `plugins/` (Claude and ChatGPT). Checked here: the
 * partner skills are the recipes and nothing else, both manifests of a plugin
 * agree, the directories' own limits hold, and nothing private is in the files.
 */
const ROOT = resolve(__dirname, "../../../../../plugins")
const PLUGINS = ["jyt-store", "jyt-partner"]
const read = (p: string) => readFileSync(join(ROOT, p), "utf8")
const json = (p: string) => JSON.parse(read(p))
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })

describe("JYT Partner skills", () => {
  it("match the recipes: run `pnpm --filter @jyt/backend plugins:build` when this fails", () => {
    const dir = join(ROOT, "jyt-partner/skills")
    const onDisk = Object.fromEntries(
      walk(dir).map((p) => [relative(dir, p), readFileSync(p, "utf8")])
    )
    expect(onDisk).toEqual(renderPartnerPluginSkills())
  })

  it("every recipe is in exactly one skill", () => {
    expect(PARTNER_PLUGIN_SKILLS.flatMap((s) => s.recipes).sort()).toEqual(
      PARTNER_RECIPES.map((r) => r.name).sort()
    )
  })
})

describe.each(PLUGINS)("%s", (name) => {
  const claude = json(`${name}/.claude-plugin/plugin.json`)
  const openai = json(`${name}/plugin.json`)
  const ui = openai.extensions["com.openai"].interface
  const server = (f: string) => Object.entries<any>(json(`${name}/${f}`).mcpServers)

  it("says the same to Claude and to ChatGPT", () => {
    for (const k of ["name", "version", "description", "license"])
      expect({ [k]: openai[k] }).toEqual({ [k]: claude[k] })
    expect(claude.name).toBe(name)
    expect(ui.displayName).toBe(claude.displayName)
    expect(server("mcp.json").map(([n, s]) => [n, s.url])).toEqual(
      server(".mcp.json").map(([n, s]) => [n, s.url])
    )
  })

  it("points at its own public server, and never at the admin one", () => {
    expect(server(".mcp.json")[0][1].url).toBe(
      name === "jyt-store"
        ? "https://v3.jaalyantra.com/mcp"
        : "https://v3.jaalyantra.com/mcp/partner"
    )
    const all = walk(join(ROOT, name)).filter((p) => !p.endsWith(".png"))
    expect(all.filter((p) => /mcp\/admin|\/admin\//.test(readFileSync(p, "utf8")))).toEqual([])
  })

  it("keeps the directories' limits", () => {
    expect(ui.displayName.length).toBeLessThanOrEqual(30)
    expect(ui.shortDescription.length).toBeLessThanOrEqual(30)
    expect(ui.longDescription.length).toBeLessThanOrEqual(4000)
    expect(ui.defaultPrompt).toHaveLength(3)
    for (const p of ui.defaultPrompt) expect(p.length).toBeLessThanOrEqual(128)
    for (const k of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"])
      expect(ui[k]).toMatch(/^https:\/\//)
    const cases = openai.extensions["com.openai"].review.test_cases
    expect([cases.positive.length, cases.negative.length]).toEqual([5, 3])
    expect(existsSync(join(ROOT, name, ui.logo))).toBe(true)
    expect(existsSync(join(ROOT, name, "LICENSE"))).toBe(true)
    expect(read(`${name}/README.md`).split(/\s+/).length).toBeGreaterThan(40)
  })

  it("each skill folder matches its name, says when to use it, and stays short", () => {
    const skills = readdirSync(join(ROOT, name, "skills"))
    expect(skills.length).toBeGreaterThanOrEqual(3)
    expect(skills.length).toBeLessThanOrEqual(6)
    for (const s of skills) {
      const text = read(`${name}/skills/${s}/SKILL.md`)
      expect(text).toMatch(new RegExp(`^---\\nname: ${s}\\ndescription: ".*Use when `))
      expect(text.split("\n").length).toBeLessThan(500)
    }
  })

  it("holds no key, token, email, phone number or record id", () => {
    const found = walk(join(ROOT, name))
      .filter((p) => !p.endsWith(".png"))
      .flatMap((p) =>
        (
          readFileSync(p, "utf8").match(
            /\b(?:pk|sk|rk)_[a-z0-9]{8,}|\b(?:order|prod|partner|store|design|cus)_?01[A-Z0-9]{10,}|[\w.+-]+@[\w-]+\.[a-z]{2,}|\+?\b\d{10,12}\b/gi
          ) ?? []
        ).map((m) => `${relative(ROOT, p)}: ${m}`)
      )
    expect(found).toEqual([])
  })
})

it("the store skills name only store tools a shopper can call", () => {
  const readable = new Set(STORE_MCP_TOOLS.filter((t) => !t.write).map((t) => t.name))
  const text = walk(join(ROOT, "jyt-store/skills")).map((p) => readFileSync(p, "utf8")).join("\n")
  const named = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1])
  expect(named.length).toBeGreaterThan(5)
  expect(named.filter((n) => n !== "region_id" && !readable.has(n))).toEqual([])
})
