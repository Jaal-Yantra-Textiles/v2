# JYT Store

Find clothing and textiles made by small workshops, sold by JYT and its partner shops.

## What it does

- **Find a piece**: search in your own words, or browse a shop by collection and category.
- **Compare pieces**: put price, size and material side by side, with prices for your country.
- **Who made it**: read the maker's story where one is published.

Try: "Find me a handwoven cotton stole under 100 euros" or "Which JYT shops sell shirts, and in what sizes?"

## Buying

The assistant gives you a link to the shop's own page, and you buy there. It takes no orders and no payments. Never type a card number into a conversation.

## Install in Claude Code

```
/plugin install jyt-store --marketplace <owner>/<repo>
```

`<owner>/<repo>` is the public repository this folder is published from.

## Data

The connector is at `v3.jaalyantra.com`. It needs no account. It receives the words you search for and the country you give for prices, and it answers from the public shop. The plugin stores nothing itself. See the [privacy policy](https://www.jaalyantra.com/privacy-policy).

Help: https://www.jaalyantra.com/contact
