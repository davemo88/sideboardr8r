import { NextResponse } from "next/server";
import { scrapeGoldfishMeta } from "@/lib/scrape/goldfish";

// Live scrape on demand — never statically cached.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await scrapeGoldfishMeta();
    return NextResponse.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
