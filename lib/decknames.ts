// Deck-name normalization so we can join names across data sources.
//
// MTGGoldfish, mtgdecks.net and the user's own column headers all spell the
// same archetype slightly differently, e.g.:
//   goldfish:  "Goryo's Vengeance"      mtgdecks: "Esper Reanimator"
//   goldfish:  "Domain Zoo"             mtgdecks: "Domain Aggro"
//   goldfish:  "Esper Blink"            mtgdecks: "Esper Blink"
//
// We reduce each name to a canonical key. First we strip noise, then we apply
// an alias table that maps known synonyms onto a shared canonical key.

/** Lowercase, decode entities, strip punctuation/filler to a bare slug. */
export function slugify(name: string): string {
  return name
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .toLowerCase()
    .replace(/generic/g, "") // goldfish injects "Generic" into some tile names
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
}

// Synonym groups: every slug in a group maps to the group's first entry.
// Only verified cross-source synonyms belong here — over-merging (e.g.
// collapsing Jeskai Blink into Azorius Blink) would silently fuse two distinct
// matchup columns, so genuinely ambiguous names are left to fall back instead.
const SYNONYM_GROUPS: string[][] = [
  ["goryos-vengeance", "esper-goryos", "esper-reanimator", "esper-goryo-s"],
  ["domain-zoo", "domain-aggro", "domain"],
  ["belcher", "tameshi-belcher"],
  ["affinity", "izzet-metalcraft"], // mtgdecks lists Affinity as "Izzet Metalcraft"
  ["gruul-basking-broodscale-combo", "eldrazi-bloodchief-combo"], // same deck on mtgdecks
  ["yawgmoth", "golgari-yawgmoth"], // goldfish "Yawgmoth" = mtgdecks "Golgari Yawgmoth"
];

const ALIAS: Record<string, string> = {};
for (const group of SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const member of group) ALIAS[member] = canonical;
}

/** Canonical join key for an archetype name from any source. */
export function deckKey(name: string): string {
  const slug = slugify(name);
  return ALIAS[slug] ?? slug;
}

/** Human-friendly display name, decoding entities and cleaning quirks. */
export function displayName(name: string): string {
  return name
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/Generic/g, "")
    .trim();
}
