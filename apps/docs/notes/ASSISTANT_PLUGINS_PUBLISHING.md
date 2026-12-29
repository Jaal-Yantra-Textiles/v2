# Publishing the JYT plugins for Claude and ChatGPT

Written 2026-12-29. The plugins are in `plugins/`. Nothing here has been submitted or published.
Rules change: open the linked page before you submit.

| | JYT Store | JYT Partner |
| --- | --- | --- |
| Address | `https://v3.jaalyantra.com/mcp` | `https://v3.jaalyantra.com/mcp/partner` |
| Sign in | none, read only | JYT partner account |

The admin address is never part of a plugin or a listing.

## Use them now, no review

**Claude**: claude.ai, Settings, Connectors, Add custom connector, paste the address. JYT Partner then asks for the partner sign-in.

**ChatGPT**: chatgpt.com/plugins, the plus button, Add custom MCP server, paste the address, accept the warning, Create as a plugin. ([page](https://developers.openai.com/plugins/build/plugins))

This gives the tools without the skills. In Claude Code the whole plugin installs from a folder: see `plugins/README.md`.

## Before either review

1. Deploy the branch. The live store address refuses any question without a `store`, and that fix is in it.
2. Set `MCP_DIRECTORY_MODE=true` on the server. It hides refunds, payment capture, ID card and similar tools on `/mcp/partner`, and internal ids on `/mcp`. It applies to every connection on those two addresses, your own included. The partner app is not affected.
3. Approve and publish the privacy text below.
4. Make a partner account with invented designs, orders and a job, and no two-step sign-in. Enter its login only in the review forms.
5. Make a public repository, `jyt-plugins`, holding only the content of `plugins/`.

Why a separate repository: a Claude plugin is read from a public repository of at most 10,000 files and 50 MB packed, without submodules ([page](https://claude.com/docs/plugins/submit)). This one has about 12,900 files and a submodule.

## Claude

Needs a paid plan. On Team or Enterprise, an Owner submits. ([connector rules](https://claude.com/docs/connectors/building/submission), [review criteria](https://claude.com/docs/connectors/building/review-criteria), [plugin rules](https://claude.com/docs/plugins/submit))

1. Open claude.ai/directory/manage, Submit new, **MCP connector**. Do it once for each address.
2. Text and icon: copy from `plugins/<name>/plugin.json` and `assets/icon.png`.
3. Links: documentation `https://www.jaalyantra.com/docs/partners`, privacy `https://www.jaalyantra.com/privacy-policy`, support `https://www.jaalyantra.com/contact`.
4. For JYT Partner, give the test login in the form.
5. Submit new, **Plugin bundle**. Pick `jyt-plugins` and the folder `jyt-store`. Again for `jyt-partner`. Validate, answer the data and compliance questions yourself, submit.
6. After approval, press Publish.

## ChatGPT

([submission](https://developers.openai.com/plugins/deploy/submission), [guidelines](https://developers.openai.com/plugins/plugin-guidelines))

1. platform.openai.com: verify the business. Use a project without EU data residency.
2. Submit JYT Partner first. OpenAI gives a domain token. Set it as `OPENAI_APPS_CHALLENGE_TOKEN` and restart. `/.well-known/openai-apps-challenge` then answers with it.
3. Upload the plugin folder as a ZIP. Names, texts, example prompts, and the five and three test cases are read from `plugin.json`.
4. Add in the form: the test login, a short demo video, the countries.
5. The address holds one token at a time. For JYT Store, change the token after JYT Partner is verified, or serve it from another hostname.

## Privacy page: text to approve

The page is dated January 2025 and says nothing about assistants. Both directories ask for it. Proposed section:

> **Using JYT through an AI assistant**
>
> You can connect JYT to an assistant such as Claude or ChatGPT.
>
> *JYT Store* needs no account. We receive the words you search for and the country you choose for prices.
>
> *JYT Partner* works only after you sign in and allow it. When you ask about your designs, orders, stock, jobs or payments, we send the answer to the assistant you use. An order can include your customer's name, address, phone number and email. What you ask the assistant to save is stored in your JYT account.
>
> The company that runs the assistant handles what it receives under its own terms and privacy policy. We do not control that. Its settings decide how long a conversation is kept and whether it is used for training. If you share your customers' details this way, tell them where your law requires it.
>
> We keep a record of which tool was used, when, on which record, by which account, and any error, to keep the service safe and working. We do not receive the rest of your conversation, and we do not sell this data.
>
> To stop, disconnect JYT in the assistant's settings. To have JYT remove the access or delete data, write to us at the address below.

Check before approving:

- "We do not receive the rest of your conversation" is true only with `MCP_DIRECTORY_MODE=true`. Without it, tools also accept a `context` note in which the assistant may say why it is asking, and that note is kept.
- How long JYT keeps the tool-use records. The directories ask for a period, and none is written down.
- The date at the bottom of the page has to change.
- A lawyer should read the sentence about customers' details.
