# Developer docs

Plain markdown about how the code works. This repository is public, so nothing internal goes here.

- `docs/implementation`, `docs/reference`, `docs/protocol`, `docs/guides` — implementation notes and internal how-tos

Roadmaps, plans, audits, handoffs and session notes live outside this repository, in the founder's private
notes. A code comment that says `private-notes/<FILE>.md` points there.

## Public guides live on the website

The Docusaurus site that served docs.jaalyantra.com was retired on 2026-12-02 (#2722).
Public, customer- and partner-facing guides now live in the **jyt-web** repo
(`content/docs/guides/<section>/<guide>.md`) and are served at
**https://www.jaalyantra.com/docs**. docs.jaalyantra.com redirects there (Cloudflare rule).

To publish a guide: write it in jyt-web `content/docs/guides/`, check it has no ids,
emails, keys or internal notes, and push. Screenshots go in jyt-web `public/docs-img/`.
