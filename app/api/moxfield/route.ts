import { NextRequest, NextResponse } from "next/server";
import { fetchMoxfieldDeck } from "@/lib/scrape/moxfield";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const input = req.nextUrl.searchParams.get("url") ?? "";
  if (!input) {
    return NextResponse.json({ error: "Missing ?url= parameter" }, { status: 400 });
  }
  try {
    const deck = await fetchMoxfieldDeck(input);
    return NextResponse.json(deck);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
