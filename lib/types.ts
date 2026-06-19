// Shared domain types for the sideboard matrix.

/** A deck in the metagame with its expected share (fraction 0..1). */
export interface MetaDeck {
  /** Display name as scraped from MTGGoldfish. */
  name: string;
  /** Normalized key for joining across data sources. */
  key: string;
  /** Metagame share as a fraction, e.g. 0.103 for 10.3%. */
  share: number;
}

/** Result of scraping MTGGoldfish's Modern metagame page. */
export interface MetaResponse {
  format: string;
  source: string;
  fetchedAt: string;
  decks: MetaDeck[];
}

/** One opponent matchup winrate for a given "your deck" row. */
export interface MatchupWinrate {
  /** Opponent deck display name. */
  opponent: string;
  /** Opponent normalized key. */
  opponentKey: string;
  /** Midpoint winrate as a fraction 0..1. */
  winrate: number;
  /** Number of matches the winrate is based on (sample size). */
  matches: number;
}

/** Result of scraping mtgdecks.net's Modern winrate matrix. */
export interface WinrateResponse {
  format: string;
  source: string;
  fetchedAt: string;
  /** All deck names that appear as rows (selectable as "your deck"). */
  decks: { name: string; key: string }[];
  /** matrix[yourDeckKey] = list of matchup winrates vs each opponent. */
  matrix: Record<string, MatchupWinrate[]>;
}
