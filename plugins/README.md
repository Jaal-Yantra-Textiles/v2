# JYT plugins

Two plugins for Claude and ChatGPT.

| Plugin | For | Connector |
| --- | --- | --- |
| [JYT Store](jyt-store) | Shoppers | `https://v3.jaalyantra.com/mcp` (open, read only) |
| [JYT Partner](jyt-partner) | Makers and sellers with a JYT account | `https://v3.jaalyantra.com/mcp/partner` (sign in) |

## Try them in Claude Code

```
claude plugin marketplace add ./plugins
claude plugin install jyt-store@jyt-plugins
claude plugin install jyt-partner@jyt-plugins
```

## Files

Each plugin folder serves both assistants. Claude reads `.claude-plugin/plugin.json` and `.mcp.json`. ChatGPT reads `plugin.json` and `mcp.json`. Both read `skills/`.

The skills of JYT Partner are written from the JYT recipes. Do not edit them by hand: change the recipe and run `pnpm --filter @jyt/backend plugins:build`.

Nothing private belongs in this folder: no keys, no real names, no orders.
