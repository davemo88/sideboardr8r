# sideboardr8r

A sideboard matrix for **Magic: the Gathering (Modern)** that doesn't just track
which cards you bring in per matchup — it estimates each card's **value against
the live metagame**.

## The idea

The classic sideboard plan is a grid: sideboard cards down the side, matchup
decks across the top, and the number of copies you board in for each matchup in
the cells. This app keeps that grid but adds real metagame valuation on top of
it, pulling live data and combining it with a card's draw probability.

For every matchup `d`, a card's contribution to your overall match winrate is:

```
contribution(d) = metaShare(d) × P(draw ≥1 copy) × (withCardWinrate(d) − baseWinrate(d))
```

Summed across the field, this is the **Meta Value** column: roughly how many
percentage points the card adds to your expected match winrate across the
metagame, discounted by how often you actually draw it.

### Where the three inputs come from

1. **Metagame share** per deck — scraped live from
   [MTGGoldfish](https://www.mtggoldfish.com/metagame/modern).
2. **Base winrate** vs each deck — scraped live from
   [mtgdecks.net](https://mtgdecks.net/Modern/winrates), which publishes a full
   deck-vs-deck matchup matrix. You pick *your* deck and the app reads that row.
3. **Winrate with the card in your opening hand** — you supply this per matchup.
   It's weighted by the **hypergeometric probability** of having ≥1 copy in your
   opening 7, given how many copies you board in.

## Importing a deck & the balance check

Paste a **Moxfield deck URL** and hit *Import from Moxfield* to auto-populate
the sideboard cards (and the maindeck). Below the sideboard there's a
**maindeck section** where you enter how many copies of each maindeck card get
boarded *out* per matchup. The **Balance (in − out)** row at the bottom checks
that, for every matchup, the number of cards you bring in equals the number you
take out — green when balanced, red when it's off.

## Running

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # valuation + hypergeometric + name-join unit tests
npm run build
```

> **Note:** mtgdecks.net is behind Cloudflare and fingerprints the TLS
> handshake, so Node's `fetch` gets a 403. The scraper falls back to `curl`
> (whose handshake looks like a browser's), so `curl` must be on the PATH.

## Project layout

| Path | What |
| --- | --- |
| `lib/hypergeometric.ts` | P(≥1 copy in opening hand) |
| `lib/valuation.ts` | metagame value computation |
| `lib/decknames.ts` | cross-source deck-name normalization / aliases |
| `lib/scrape/goldfish.ts` | MTGGoldfish meta-share parser |
| `lib/scrape/mtgdecks.ts` | mtgdecks.net matchup-matrix parser |
| `lib/scrape/moxfield.ts` | Moxfield deck import (mainboard + sideboard) |
| `lib/scrape/fetchPage.ts` | browser-UA fetch with curl fallback |
| `app/api/meta`, `app/api/winrates`, `app/api/moxfield` | live-fetch API routes |
| `app/page.tsx` | the interactive matrix UI |

## Known limitations / next steps

- **Name joins:** ~3 of the top Modern decks (e.g. Affinity, Eldrazi variants)
  don't map cleanly between the two sources and fall back to a 50% base winrate
  (shown as "no base wr"). Add entries to `SYNONYM_GROUPS` in `lib/decknames.ts`
  to fix specific ones.
- Opening-hand probability assumes 7 cards, no mulligan model (London mulligan
  could be added).
- Modern only, by design for now.
- Scrapes are live on every request; a cache layer would reduce load.
