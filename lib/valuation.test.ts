import { test } from "node:test";
import assert from "node:assert/strict";
import { probAtLeastOneInHand, hypergeometricPmf } from "./hypergeometric";
import { valueCard, blendedPHand } from "./valuation";
import { deckKey } from "./decknames";
import { lookupBaseWinrate } from "./matchup";

const approx = (a: number, b: number, eps = 1e-3) =>
  assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test("probAtLeastOneInHand: edge cases", () => {
  assert.equal(probAtLeastOneInHand(0), 0);
  approx(probAtLeastOneInHand(60), 1);
  // 4 copies in 60, opening 7: known ~0.399
  approx(probAtLeastOneInHand(4), 0.3994);
  // 1 copy in 60, opening 7: exactly 7/60
  approx(probAtLeastOneInHand(1), 7 / 60);
  // 2 copies in 60, opening 7
  approx(probAtLeastOneInHand(2), 0.2215);
});

test("hypergeometricPmf sums to 1 over k", () => {
  let sum = 0;
  for (let k = 0; k <= 4; k++) sum += hypergeometricPmf(k, 60, 4, 7);
  approx(sum, 1);
});

test("valueCard: combines share, blended draw prob, and lift", () => {
  // One matchup: 10% meta, base 50%, with-card 80%, 4 in on play and draw.
  const res = valueCard([
    {
      opponentKey: "boros-energy",
      metaShare: 0.1,
      baseWinrate: 0.5,
      boardInPlay: 4,
      boardInDraw: 4,
      cardWinrate: 0.8,
    },
  ]);
  // pHand blends the 7-card (play) and 8-card (draw) cases 50/50.
  const expected = 0.1 * blendedPHand(4, 4) * 0.3;
  approx(res.totalValue, expected);
  assert.equal(res.perMatchup[0].active, true);
});

test("valueCard: draw hand size raises P above pure play", () => {
  // Same 2 copies on play and draw: blended P sits between P(2|7) and P(2|8).
  const blended = blendedPHand(2, 2);
  assert.ok(blended > probAtLeastOneInHand(2, 60, 7));
  assert.ok(blended < probAtLeastOneInHand(2, 60, 8));
});

test("valueCard: ignores matchups without card winrate or board-in", () => {
  const res = valueCard([
    { opponentKey: "a", metaShare: 0.2, baseWinrate: 0.5, boardInPlay: 0, boardInDraw: 0, cardWinrate: 0.9 },
    { opponentKey: "b", metaShare: 0.2, baseWinrate: 0.5, boardInPlay: 3, boardInDraw: 3 }, // no card wr
  ]);
  assert.equal(res.totalValue, 0);
  assert.equal(res.perMatchup.every((m) => !m.active), true);
});

test("valueCard: counts a matchup boarded in only on the draw", () => {
  const res = valueCard([
    { opponentKey: "a", metaShare: 0.1, baseWinrate: 0.5, boardInPlay: 0, boardInDraw: 3, cardWinrate: 0.7 },
  ]);
  assert.ok(res.totalValue > 0);
  assert.equal(res.perMatchup[0].active, true);
});

test("valueCard: negative lift lowers value", () => {
  const res = valueCard([
    { opponentKey: "a", metaShare: 0.1, baseWinrate: 0.6, boardInPlay: 2, boardInDraw: 2, cardWinrate: 0.4 },
  ]);
  assert.ok(res.totalValue < 0);
});

test("lookupBaseWinrate: direct, inverse fallback, and miss", () => {
  const matrix = {
    "boros-energy": [
      { opponent: "Affinity", opponentKey: "affinity", winrate: 0.58, matches: 12 },
    ],
    "amulet-titan": [
      { opponent: "Boros Energy", opponentKey: "boros-energy", winrate: 0.45, matches: 11 },
    ],
  };
  // Direct hit.
  const direct = lookupBaseWinrate(matrix, "boros-energy", "affinity");
  assert.deepEqual(direct, { winrate: 0.58, matches: 12, derived: false });
  // No direct column for amulet-titan in boros row -> invert amulet's row.
  const inv = lookupBaseWinrate(matrix, "boros-energy", "amulet-titan");
  approx(inv!.winrate, 0.55);
  assert.equal(inv!.derived, true);
  // Neither direction present.
  assert.equal(lookupBaseWinrate(matrix, "boros-energy", "mystery"), null);
});

test("deckKey: joins cross-source synonyms", () => {
  assert.equal(deckKey("Goryo's Vengeance"), deckKey("Esper Reanimator"));
  assert.equal(deckKey("Domain Zoo"), deckKey("Domain Aggro"));
  assert.equal(deckKey("Boros Energy"), "boros-energy");
});
