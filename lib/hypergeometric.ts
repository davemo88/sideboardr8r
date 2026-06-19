// Hypergeometric probabilities for "do I have this card in my opening hand?"
//
// A constructed Magic deck is a population of `deckSize` cards containing
// `copies` successes (the sideboard card). You draw `handSize` without
// replacement. We want P(at least one copy in the opening hand).

/** ln of the binomial coefficient C(n, k), via lgamma, to avoid overflow. */
function lnChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);
}

// Lanczos approximation for ln(Gamma(x)).
const G = 7;
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028,
  771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
function lnGamma(x: number): number {
  if (x < 0.5) {
    // Reflection formula.
    return (
      Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x)
    );
  }
  x -= 1;
  let a = LANCZOS[0];
  const t = x + G + 0.5;
  for (let i = 1; i < G + 2; i++) a += LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/**
 * P(exactly k successes drawn) from a population of N with K successes,
 * drawing n without replacement.
 */
export function hypergeometricPmf(
  k: number,
  N: number,
  K: number,
  n: number,
): number {
  if (k < 0 || k > K || k > n || n - k > N - K) return 0;
  return Math.exp(lnChoose(K, k) + lnChoose(N - K, n - k) - lnChoose(N, n));
}

/**
 * P(at least one copy in the opening hand).
 *
 * @param copies  number of copies of the card in the deck (K)
 * @param deckSize total deck size (N), default 60
 * @param handSize cards drawn (n), default 7 (opening hand)
 */
export function probAtLeastOneInHand(
  copies: number,
  deckSize = 60,
  handSize = 7,
): number {
  if (copies <= 0) return 0;
  if (copies >= deckSize) return 1;
  // P(>=1) = 1 - P(0 successes).
  return 1 - hypergeometricPmf(0, deckSize, copies, handSize);
}
