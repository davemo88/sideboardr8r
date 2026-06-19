// Metagame valuation of a sideboard card.
//
// For each matchup d the card adds value only when (a) you board it in and
// (b) you actually draw it. The expected lift to your overall match winrate is:
//
//   contribution(d) = metaShare(d) · P(draw ≥1 copy) · (cardWinrate(d) − baseWinrate(d))
//
// You can board in a different number of copies on the play vs the draw, and on
// the draw you see one more card by your first turn, so P(draw ≥1 copy) is the
// average of the play case (7-card hand) and the draw case (8-card hand),
// weighted by how often you're on the play (≈50% over a match).
//
// Summed over all matchups, this is how many expected winrate points the card
// buys you across the field — the metagame-weighted replacement for the
// spreadsheet's count-based "Uniform Meta Value" column.

import { probAtLeastOneInHand } from "./hypergeometric";

export const PLAY_HAND = 7;
export const DRAW_HAND = 8; // on the draw you've drawn for the turn
export const PLAY_PROB = 0.5; // share of games on the play over a match

export interface MatchupInput {
  opponentKey: string;
  /** Expected metagame share, fraction 0..1. */
  metaShare: number;
  /** Your base winrate vs this deck, fraction 0..1. */
  baseWinrate: number;
  /** Copies brought in on the play. */
  boardInPlay: number;
  /** Copies brought in on the draw. */
  boardInDraw: number;
  /** Your winrate when the card is in your opening hand, fraction 0..1. */
  cardWinrate?: number;
}

export interface MatchupContribution {
  opponentKey: string;
  /** Blended P(≥1 copy in opening hand) across play/draw. */
  pHand: number;
  /** cardWinrate − baseWinrate (the raw matchup swing). */
  lift: number;
  /** metaShare · pHand · lift — contribution to overall winrate. */
  contribution: number;
  /** Whether this matchup had enough data to contribute. */
  active: boolean;
}

export interface CardValuation {
  /** Sum of contributions, as a fraction of overall winrate. */
  totalValue: number;
  perMatchup: MatchupContribution[];
}

/** Blended draw probability across the play (7-card) and draw (8-card) cases. */
export function blendedPHand(
  boardInPlay: number,
  boardInDraw: number,
  deckSize = 60,
): number {
  const onPlay = probAtLeastOneInHand(boardInPlay, deckSize, PLAY_HAND);
  const onDraw = probAtLeastOneInHand(boardInDraw, deckSize, DRAW_HAND);
  return PLAY_PROB * onPlay + (1 - PLAY_PROB) * onDraw;
}

export function valueCard(
  matchups: MatchupInput[],
  deckSize = 60,
): CardValuation {
  const perMatchup: MatchupContribution[] = matchups.map((m) => {
    const boardedIn = m.boardInPlay > 0 || m.boardInDraw > 0;
    const hasData =
      boardedIn && m.cardWinrate != null && Number.isFinite(m.cardWinrate);
    const pHand = hasData
      ? blendedPHand(m.boardInPlay, m.boardInDraw, deckSize)
      : 0;
    const lift = hasData ? (m.cardWinrate as number) - m.baseWinrate : 0;
    const contribution = hasData ? m.metaShare * pHand * lift : 0;
    return {
      opponentKey: m.opponentKey,
      pHand,
      lift,
      contribution,
      active: hasData,
    };
  });

  const totalValue = perMatchup.reduce((sum, m) => sum + m.contribution, 0);
  return { totalValue, perMatchup };
}
