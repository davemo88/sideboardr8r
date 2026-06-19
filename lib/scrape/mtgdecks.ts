// Scrape mtgdecks.net's Modern winrate page — a full deck-vs-deck matchup
// matrix. Each row is "your deck"; each column is an opponent archetype.
//
// Column headers (<th>) are: [Overall, <opponent 1>, <opponent 2>, ...].
// Each row's cells (<td>) are: [<row deck name>, <Overall cell>, <opp 1 cell>, ...]
// so cell[i] aligns with header[i-1].
//
// A matchup cell's text looks like "52%\n-\n56%\n\n54%\n2,155 matches":
// a confidence interval (low–high), the midpoint winrate, then the sample size.
// We use the midpoint as the winrate.

import { deckKey } from "../decknames";
import { fetchPage } from "./fetchPage";
import type { MatchupWinrate, WinrateResponse } from "../types";

// "/range:last30days" scopes winrates to the last 30 days (default URL = 180).
const MTGDECKS_URL = "https://mtgdecks.net/Modern/winrates/range:last30days";

const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").trim();
const decode = (s: string) =>
  s.replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ");

/** Pull the midpoint winrate (fraction) and match count out of a cell. */
function parseCell(cellHtml: string): MatchupWinrate | null {
  const text = decode(stripTags(cellHtml));
  const pcts = [...text.matchAll(/(\d{1,3})%/g)].map((m) => Number(m[1]));
  if (pcts.length === 0) return null;
  // 3 percentages => [low, high, mid]; otherwise take the only/first one.
  const mid = pcts.length >= 3 ? pcts[2] : pcts[0];
  const matchesMatch = text.match(/([\d,]+)\s*matches/);
  const matches = matchesMatch ? Number(matchesMatch[1].replace(/,/g, "")) : 0;
  return { opponent: "", opponentKey: "", winrate: mid / 100, matches };
}

export function parseMtgdecks(html: string): WinrateResponse {
  // Column headers (first is "Overall").
  const headers = [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)]
    .map((m) => decode(stripTags(m[1])))
    .filter(Boolean);

  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);

  const matrix: Record<string, MatchupWinrate[]> = {};
  const decks: { name: string; key: string }[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const nameMatch = row.match(/\/Modern\/[a-z0-9-]+"[^>]*>([^<]+)<\/a>/);
    if (!nameMatch) continue;
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    if (cells.length === 0) continue;

    const rowName = decode(nameMatch[1].trim());
    const rowKey = deckKey(rowName);
    if (seen.has(rowKey)) continue;
    seen.add(rowKey);
    decks.push({ name: rowName, key: rowKey });

    const matchups: MatchupWinrate[] = [];
    for (let i = 1; i < cells.length; i++) {
      const header = headers[i - 1];
      if (!header || header.toLowerCase() === "overall") continue;
      const parsed = parseCell(cells[i]);
      if (!parsed) continue;
      parsed.opponent = header;
      parsed.opponentKey = deckKey(header);
      matchups.push(parsed);
    }
    matrix[rowKey] = matchups;
  }

  return {
    format: "modern",
    source: MTGDECKS_URL,
    fetchedAt: new Date().toISOString(),
    decks,
    matrix,
  };
}

export async function scrapeMtgdecksWinrates(): Promise<WinrateResponse> {
  const html = await fetchPage(MTGDECKS_URL);
  const result = parseMtgdecks(html);
  if (result.decks.length === 0) {
    throw new Error("Parsed 0 decks from mtgdecks.net — page layout may have changed");
  }
  return result;
}
