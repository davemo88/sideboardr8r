// Fetch a Moxfield deck and extract its mainboard + sideboard card lists.
//
// Moxfield's public deck API returns the full deck as JSON. The boards live
// under boards.<board>.cards as a map of cardId -> { quantity, card: { name } }.
// We go through fetchPage (browser UA + curl fallback) since Moxfield is also
// behind bot protection.

import { fetchPage } from "./fetchPage";

const API = (id: string) => `https://api2.moxfield.com/v3/decks/all/${id}`;

export interface DeckCard {
  name: string;
  quantity: number;
}
export interface MoxfieldDeck {
  id: string;
  name: string;
  format: string;
  mainboard: DeckCard[];
  sideboard: DeckCard[];
}

/** Accept a full Moxfield URL or a bare public id and return the public id. */
export function parseMoxfieldId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/moxfield\.com\/decks\/([A-Za-z0-9_-]+)/);
  if (urlMatch) return urlMatch[1];
  // Otherwise treat the whole thing as an id if it looks like one.
  if (/^[A-Za-z0-9_-]{6,}$/.test(trimmed)) return trimmed;
  return null;
}

function parseBoard(board: unknown): DeckCard[] {
  const cards = (board as { cards?: Record<string, unknown> })?.cards ?? {};
  const out: DeckCard[] = [];
  for (const entry of Object.values(cards)) {
    const e = entry as { quantity?: number; card?: { name?: string } };
    const name = e?.card?.name;
    const quantity = e?.quantity ?? 0;
    if (name && quantity > 0) out.push({ name, quantity });
  }
  // Stable, readable ordering: by quantity desc then name.
  out.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
  return out;
}

export async function fetchMoxfieldDeck(input: string): Promise<MoxfieldDeck> {
  const id = parseMoxfieldId(input);
  if (!id) throw new Error("Could not parse a Moxfield deck id from the input");

  const raw = await fetchPage(API(id));
  let data: {
    publicId?: string;
    name?: string;
    format?: string;
    boards?: { mainboard?: unknown; sideboard?: unknown };
  };
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Moxfield returned a non-JSON response");
  }

  const mainboard = parseBoard(data.boards?.mainboard);
  const sideboard = parseBoard(data.boards?.sideboard);
  if (mainboard.length === 0 && sideboard.length === 0) {
    throw new Error("Deck has no cards (is it public?)");
  }

  return {
    id: data.publicId ?? id,
    name: data.name ?? "Untitled deck",
    format: data.format ?? "",
    mainboard,
    sideboard,
  };
}
