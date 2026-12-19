# Partner UI review — 2026-12-19 (founder walkthrough)

Taken on the **local** partner portal (localhost:5173) with an on-page notes
panel: as a new sign-up, as the demo producer *Studio Maker*, and as the demo
supplier *Kutch Weavers*. 20 notes. Each keeps the page and the area the
founder boxed (raw capture: `PARTNER_UI_REVIEW_2026_12_19.notes.json`).

Founder's words are kept as written; "Ask" is our reading, to confirm before
building. **Tracked in epic #2948**; each topic below names its issue.

**The direction in one line:** the portal should fit the partner and be driven
by the Assistant — fewer menus, one integrated Orders area, contextual pages,
chat where a form is heavy today.

## Sign-in and sign-up → #2939

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 1 | `/login` | "fix the styling issue" | Email / Phone switch as a simple tab; fix the wide strip on large screens. |
| 2 | `/register` | "the register at the mobile make it wizard like this, at the mobile register" | Step-by-step sign-up on mobile. |

## Onboarding → #2940

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 3 | `/onboarding/full` | "this area needs some work like possibly a chat option where user can chat their way up … setup the q/a and where we can get the rates, capabilities, etc. Adding more option like what best describes them and when prefer setting everything up, it cannot get back to automated" | **Bug:** no way back from "set everything up now" to guided setup. More partner types. Chat-led setup that records rates + capabilities. |

## Assistant → #2941

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 4 | `/assistant` | "hide the sidebar by default, … the new chat option should be … shown at the sidebar, … the chat is showing tools call get onboarding, etc needs more better UI representation, … fix quirks like product creation and failed tool calls, right now the Assistant can be the way for almost everything." | Collapsed main sidebar; chat list sidebar; tool calls as friendly cards; fix product creation + failed calls. The Assistant should do almost everything. |

## Fits the partner (contextual UI) → #2942

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 5 | sidebar | "Partner Settings based Menu and Sub Menu refer to gh issues where we show focused things." | Menu by partner type/settings (continues #2808). |
| 11 | `/` dashboard (supplier) | "Add contextual like for supplier at the dashboard should be relevant cards" | Dashboard cards per partner type. |
| 19 | design page | "only show sections that are relevant like show production plan and show create order when creating themselves for factories producing self so again contextual UI" | Design page shows only the sections that apply. |

## One integrated Orders area → #2943

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 6 | `/orders` sub-menu | "remove ALL, when on orders show all; Design Orders, Inventory Orders could be part of the filter or tabs; then move incoming deliveries to Stocks; ship for sellers and quotes, Buying requests should probably go under some other menu. Incoming deliveries … inside the Inventory Orders" | One Orders page with tabs; deliveries inside Inventory orders. |
| 12 | `/orders` (supplier) | "convert the Orders for supplier as integrated … single order with tabs instead of many submenu — Design, Inventory, Incoming Deliveries, Ship for Sellers are only orders …; quotes are actually for B2B buyers but have to structure as orders and Buying requests are pre-orders" | Tabs: All · Design · Inventory · Ship for sellers · Quotes (B2B) · Buying requests (pre-orders). |
| 7 | Designs menu | "the designs needs to be put inside the design order" | Designs live inside design orders. |
| 16 | `/orders` | "Merge the designs into integrated orders area where the design orders visible from there inside the per order." | Same as #7. |
| 17 | `/designs/create` | "This page is general for everyone … when create a design it needs to possibly be shown at the order side where an option of create a design order in draft is created" | Create design → draft design order, from Orders. |
| 15 | `/orders` | "create order for their own customers using the partner draft orders such as similar to mobile app" | New order for own customer (partner draft orders). |

## Menu clean-up → #2944

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 8 | `Tasks`, `What can you make?` | "The tasks section does not make sense here … these need a separate section, and what can you make needs re-thought; we can merge that in buying requests or … capabilities." | Tasks own section; merge "What can you make?" into Capabilities. |
| 9 | `Payment Submissions` | "Move Payment Submission inside the Settings area." | Into Settings. |

## Settings → #2945

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 10 | `/settings/terms` | "show the seller and maker terms into a table format … data table style of medusa primitives" | Terms as a data table of documents. |

## Products → #2946

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 13 | `/products/made-by-you` | "Made by you, other sellers can sell needs re-working to be placed" | Rework Made by you and its place in the menu. |
| 14 | product page | "add like people, time etc I think maker stories and etc are there should be given to them too which display as product information" | People, time, how it's made on partner products (reuse maker story / artisan detail). |

## Design page → #2947

| # | Page | Founder's note | Ask |
|---|------|----------------|-----|
| 18 | design page, "Ask makers for an estimate" | "needs better call like convert this into chat form too and also form needs like moodboard support here like canvas where these forms as elements are shown … that can be sent to maker too and choice of materials can be shown here like the page where buy handwoven material" | Estimate request as chat and/or canvas; materials via the Buy handwoven material picker. |
| 20 | design page | "The UI is very complicated needs simplified" | Simplify the design page. |

## Founder's answers (2026-12-19)

1. #2939: the styling issue is the **Email / Phone switch** on login. Make it a simple tab control, and fix how it stretches into a wide strip on large screens.
2. #2943: **Orders is everything for a partner**, and each order's details live inside that order. Designs leaves the menu. Quotes and Buying requests come from producers and become **tabs in Orders**.
3. #2944: "What can you make?" merges into **Capabilities**.
4. #2943, **Create order**: one button that routes to **Inventory order**, **Quote** or **Draft order** (own customer). The other tabs (Design, Ship for sellers, Buying requests, deliveries) are incoming orders: they reach the partner and are not created there.
5. #2942 / #2943: everything contextual keeps the partner's **role** in mind, **producer vs maker**, including the Create-order choices and the Orders tabs. Built the same way as the contextual sidebar (#2808): decide from signals the partner has (not `workspace_type`), hide what doesn't apply but keep a "see more", and use one shared rule set for sidebar, dashboard, design page and Orders.

## How these notes were taken

An overlay injected into the local portal tab (notes kept in the tab's
`localStorage` key `jyt_ui_notes`, sent to a local file at the end). Drag a box
or click an element, type the note; each note records URL, heading, the boxed
rectangle and the text under it.
