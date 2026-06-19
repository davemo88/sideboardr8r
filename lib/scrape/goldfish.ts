// Scrape MTGGoldfish's Modern metagame page for deck names + meta shares.
//
// The page renders one ".archetype-tile" block per deck. Inside each tile the
// deck name appears in an /archetype/... anchor and the meta share appears in a
// ".metagame-percentage" statistic block. Validated against the live page.

import { deckKey, displayName } from "../decknames";
import { fetchPage } from "./fetchPage";
import type { MetaDeck, MetaResponse } from "../types";

const GOLDFISH_URL = "https://www.mtggoldfish.com/metagame/modern";

// Goldfish lists a vague catch-all "Eldrazi" tile alongside the specific
// "Eldrazi Tron" archetype; the generic one has no matchup data on mtgdecks,
// so we drop it in favor of the named variant.
const EXCLUDED_KEYS = new Set(["eldrazi"]);

export function parseGoldfish(html: string): MetaDeck[] {
  const tiles = html.split("<div class='archetype-tile'").slice(1);
  const decks: MetaDeck[] = [];
  const seen = new Set<string>();

  for (const tile of tiles) {
    // Archetype slugs are usually "modern-..." but some (e.g. eldrazi-tron,
    // amulet-titan) are format-agnostic and omit the prefix — accept any.
    const nameMatch = tile.match(/\/archetype\/[^#"]+#paper">([^<]+)<\/a>/);
    const metaMatch = tile.match(
      /metagame-percentage[\s\S]*?archetype-tile-statistic-value'>\s*([0-9.]+)%/,
    );
    if (!nameMatch || !metaMatch) continue;

    const name = displayName(nameMatch[1]);
    const key = deckKey(name);
    if (seen.has(key) || EXCLUDED_KEYS.has(key)) continue;
    seen.add(key);

    decks.push({
      name,
      key,
      share: parseFloat(metaMatch[1]) / 100,
    });
  }

  return decks;
}

export async function scrapeGoldfishMeta(): Promise<MetaResponse> {
  const html = await fetchPage(GOLDFISH_URL);
  const decks = parseGoldfish(html);
  if (decks.length === 0) {
    throw new Error("Parsed 0 decks from MTGGoldfish — page layout may have changed");
  }
  return {
    format: "modern",
    source: GOLDFISH_URL,
    fetchedAt: new Date().toISOString(),
    decks,
  };
}
