// Look up your base winrate vs an opponent from mtgdecks' matchup matrix.
//
// The matrix only has columns for the most-played archetypes (≥2% of matches),
// so a legitimate opponent can appear as a row but not as a column. Matchup
// data is directional, though: if "your deck vs opponent" is missing we can use
// the opponent's row — winrate(A vs B) ≈ 1 − winrate(B vs A) — and flag it as
// derived.

import type { MatchupWinrate } from "./types";

export interface BaseWinrate {
  winrate: number;
  matches: number;
  /** True when computed by inverting the opponent's row. */
  derived: boolean;
}

export function lookupBaseWinrate(
  matrix: Record<string, MatchupWinrate[]>,
  yourKey: string,
  opponentKey: string,
): BaseWinrate | null {
  const direct = (matrix[yourKey] ?? []).find(
    (m) => m.opponentKey === opponentKey,
  );
  if (direct) {
    return { winrate: direct.winrate, matches: direct.matches, derived: false };
  }
  const inverse = (matrix[opponentKey] ?? []).find(
    (m) => m.opponentKey === yourKey,
  );
  if (inverse) {
    return {
      winrate: 1 - inverse.winrate,
      matches: inverse.matches,
      derived: true,
    };
  }
  return null;
}
