// Scryfall card-name autocomplete.
//
// Scryfall's autocomplete endpoint is a public, CORS-enabled API
// (Access-Control-Allow-Origin: *) intended for client-side use, so we call it
// directly from the browser. It returns up to 20 catalog card names matching a
// partial query.
//
// Docs: https://scryfall.com/docs/api/cards/autocomplete

const ENDPOINT = "https://api.scryfall.com/cards/autocomplete";

export async function autocompleteCardNames(
  query: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `${ENDPOINT}?q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) throw new Error(`Scryfall autocomplete HTTP ${res.status}`);
  const data = await res.json();
  return Array.isArray(data?.data) ? (data.data as string[]) : [];
}
