/**
 * The founder's report: "Meta, base and link tags aren't allowed in an email"
 * on an email nobody had touched. Every default a partner can edit must save
 * as it is, and nothing dangerous may slip in with the head tags.
 */
import { PARTNER_EMAILS } from "../catalogue"
import { findHtmlProblems } from "../html-safety"
import { getPartnerEmail, savePartnerEmail } from "../manage"
import { validatePartnerEmail } from "../validate"
import { fakeContainer, fakeTemplates } from "./fake"

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

const check = (html_content: string, subject = "Hello") =>
  validatePartnerEmail({ subject, html_content }, { subject: "{{customer_name}}", html_content: "{{order_url}}{{pay_url}}{{note}}" })
const refused = (html: string): string => {
  const r = check(html) as any
  return r.ok ? "" : r.errors.join(" ")
}

describe("every default a partner can edit", () => {
  it.each(PARTNER_EMAILS.map((e) => [e.template_key, e] as const))("%s saves unchanged", (_k, e) => {
    expect(validatePartnerEmail(e.shipped, e.shipped)).toEqual({ ok: true })
  })

  it.each([
    ["shared JYT", undefined],
    ["a dedicated store", "store"],
  ])("opens and saves through the real save path on %s", async (_n, profile) => {
    delete process.env.JYT_INSTANCE_PROFILE
    delete process.env.JYT_LINK_PARTNER_ID
    if (profile) process.env.JYT_INSTANCE_PROFILE = profile
    for (const e of PARTNER_EMAILS) {
      const container = fakeContainer({ templates: fakeTemplates([]) }) as any
      const now = await getPartnerEmail(container, "partner_a", e.template_key)
      const saved = await savePartnerEmail(container, "partner_a", e.template_key, {
        subject: now.subject,
        html_content: now.html_content,
      })
      expect(saved.html_content).toBe(now.html_content)
    }
  })

  // The head JYT's own rows carry on shared JYT, tag for tag.
  it("accepts the head of JYT's own emails", () => {
    expect(
      check(`<!doctype html>
<html lang="en"><head>
<meta charset="UTF-8" />
<meta http-equiv="x-ua-compatible" content="ie=edge">
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light only" />
<meta name='format-detection' content='telephone=no'>
<META
  NAME="Viewport"
  CONTENT="width=device-width">
<title>{{customer_name}}</title>
<style>@media (max-width:600px){.a{width:100%!important;background:url(https://example.com/a.png)}}</style>
</head><body style="margin:0"><!--[if mso]><table><tr><td><![endif]-->
<a href="{{order_url}}">See it</a> <a href="{{store.url}}/pages/contact?x=1:2">Ask</a> <a href="mailto:{{store.support_email}}">Write</a>
<a href="{{#if pay_url}}{{pay_url}}{{else}}https://example.com{{/if}}">Pay</a>
<td {{#if note}}bgcolor="#fff"{{/if}}>5 < 6 and one = two, online = yes, your data: fine</td></body></html>`)
    ).toEqual({ ok: true })
  })
})

describe("what stays refused", () => {
  const LINE = "<p>one</p>\n<p>two</p>\n"
  it.each([
    ["refresh", `<meta http-equiv="refresh" content="0;url=https://evil.example">`, /Line 3: This <meta>/],
    ["refresh in capitals, split over lines", `<META\n HTTP-EQUIV\n=\n'Refresh'\n content="0">`, /Line 3: This <meta>/],
    ["refresh written with entities", `<meta http-equiv="refr&#101;sh" content="0">`, /This <meta>/],
    ["refresh beside a safe name", `<meta name="viewport" http-equiv="refresh" content="0">`, /This <meta>/],
    ["refresh given twice", `<meta http-equiv="x-ua-compatible" http-equiv="refresh" content="0">`, /This <meta>/],
    ["refresh split by a note", `<me{{! x }}ta http-equiv="ref{{! x }}resh" content="0">`, /This <meta>/],
    ["refresh from a value", `<meta http-equiv="{{note}}" content="0">`, /This <meta>/],
    ["a content policy", `<meta http-equiv="Content-Security-Policy" content="x">`, /This <meta>/],
    ["an unknown meta", `<meta name="referrer" content="unsafe-url">`, /This <meta>/],
    ["base", `<BASE href="https://evil.example/">`, /Line 3: <base>/],
    ["a stylesheet link", `<link rel="stylesheet" href="https://evil.example/a.css">`, /Line 3: <link>/],
    ["a link in a comment", `<!-- <link rel=stylesheet href=https://evil.example> -->`, /<link>/],
    ["script", `<ScRiPt>alert(1)</script>`, /Line 3: Scripts/],
    ["script split by a note", `<scr{{! x }}ipt>alert(1)</script>`, /Scripts/],
    ["script split by a block", `<scr{{#if note}}ipt{{/if}}>`, /./],
    ["script opened in a block", `{{#if note}}<{{/if}}script>`, /tag's name/],
    ["script behind a quote in a comment", `<!-- <a title=" --><script>x</script><b title="">`, /Scripts/],
    ["script after an escaped {{", `\\{{<script>alert(1)</script>}}`, /Scripts/],
    ["script in a raw block", `{{{{raw}}}}<script>x</script>{{{{/raw}}}}`, /./],
    ["script printed by a helper", `<{{capitalize "script"}}>`, /tag's name/],
    ["frame", `<iframe\nsrc="https://evil.example"></iframe>`, /Frames/],
    ["form", `<form action="https://evil.example"><input name="card">`, /Forms/],
    ["svg", `<svg/onload=alert(1)>`, /SVG/],
    ["namespaced svg script", `<x:script>1</x:script>`, /Scripts/],
    ["math", `<math><mtext>`, /SVG/],
    ["handler", `<img src="https://example.com/a.png" onerror="alert(1)">`, /Event handlers/],
    ["handler after a slash", `<img/src="https://example.com/a.png"/onerror=alert(1)>`, /Event handlers/],
    ["handler after a quote", `<img alt="x"onerror=alert(1)>`, /Event handlers/],
    ["handler on its own line", `<img\nonerror\n=\nalert(1)>`, /Event handlers/],
    ["handler split by a block", `<img o{{#if note}}nerror=alert(1){{/if}} src="https://example.com">`, /Event handlers/],
    ["handler hidden by quotes in an if", `<b title="{{#if note}}"{{else}}" id="{{/if}} onclick=alert(1) ">`, /Event handlers/],
    ["handler named by a helper", `<b {{capitalize "onclick"}}="alert(1)">`, /attribute's name/],
    ["javascript link", `<a href="javascript:alert(1)">`, /https:\/\//],
    ["javascript with spaces and tabs", `<a href=" java\tscr\nipt:alert(1)">`, /https:\/\//],
    ["javascript with entities", `<a href="&#106;ava&#x73cript&colon;alert(1)">`, /https:\/\//],
    ["javascript without quotes", `<a href=javascript:alert(1)>`, /https:\/\//],
    ["javascript split by a note", `<a href="java{{! x }}script:alert(1)">`, /https:\/\//],
    ["javascript split by a block", `<a href="java{{#if note}}{{/if}}script:alert(1)">`, /https:\/\//],
    ["javascript in one side of an if", `<a href="{{#if note}}https://example.com{{else}}javascript:alert(1){{/if}}">`, /https:\/\//],
    ["javascript finished by a helper", `<a href="j{{capitalize "a"}}vascript:alert(1)">`, /https:\/\//],
    ["scheme from a value", `<a href="{{note}}:alert(1)">`, /https:\/\//],
    ["data picture", `<img src="data:text/html;base64,AAAA">`, /https:\/\//],
    ["file link", `<a href="file:///etc/passwd">`, /https:\/\//],
    ["srcdoc", `<div srcdoc="x">`, /srcdoc/],
    ["css import", `<style>@import url("https://evil.example/a.css");</style>`, /@import/],
    ["css import with an escape", `<style>@\\69mport "https://evil.example/a.css";</style>`, /@import/],
    ["css import split by a comment", `<style>@imp/**/ort "x";</style>`, /@import/],
    ["css url javascript", `<div style="background:url( 'javascript:alert(1)')">`, /https:\/\//],
    ["css url data", `<div style="background:url(data:text/html,x)">`, /styles must start/],
    ["css url with entities", `<div style="background:&#117;rl(data:text/html,x)">`, /styles must start/],
    ["css expression", `<div style="width:expression(alert(1))">`, /run code/],
    ["raw value", `<p>{{{note}}}</p>`, /Line 3: Use \{\{name\}\}/],
    ["raw value with &", `<p>{{&note}}</p>`, /raw values/],
    ["raw value with ~", `<p>{{~{note}~}}</p>`, /raw values/],
    ["partial", `{{~> other}}`, /Partials/],
    ["open quote", `<a href="https://example.com>Shop</a>`, /never closed/],
  ])("%s", (_name, html, message) => {
    expect(refused(LINE + html)).toMatch(message)
  })

  it("names the right line after blocks and notes", () => {
    const html = `<p>1</p>\n{{#if note}}\n<p>3</p>\n{{else}}\n<p>5</p>\n{{/if}}\n{{! seven }}\n<base href="https://example.com">`
    expect(findHtmlProblems(html)).toEqual([{ message: expect.stringMatching(/<base>/), line: 8 }])
  })

  it("says each problem once", () => {
    const r = check(`<script></script><script></script>`) as any
    expect(r.errors).toEqual(["Line 1: Scripts aren't allowed in an email."])
  })

  it("checks the subject too", () => {
    expect((check("<p>x</p>", "Hi <script>1</script>") as any).errors.join(" ")).toMatch(/In the subject: Scripts/)
  })

  it("answers quickly on a hostile 100,000 characters", () => {
    const t = Date.now()
    for (const unit of ['<a "', "<a b=c ", "<", "&#", `<a href="x`, "<a>", "@import/*"]) {
      check(unit.repeat(Math.floor(99_000 / unit.length)) + ">")
    }
    expect(Date.now() - t).toBeLessThan(8000)
  })
})
