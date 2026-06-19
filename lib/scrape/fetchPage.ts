// Both MTGGoldfish and mtgdecks.net return 403 to non-browser clients.
//
// A realistic User-Agent is enough for MTGGoldfish, but mtgdecks.net sits
// behind Cloudflare and fingerprints the TLS handshake — Node's `fetch`
// (undici) gets a 403 challenge no matter what headers we send, while `curl`
// (whose TLS fingerprint looks like a browser's) sails through. So we try
// native fetch first (fast, no subprocess) and fall back to curl on failure.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent": BROWSER_UA,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

async function fetchViaUndici(url: string): Promise<string> {
  const res = await fetch(url, { headers: BROWSER_HEADERS, cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchViaCurl(url: string): Promise<string> {
  const args = [
    "--silent",
    "--show-error",
    "--location", // follow redirects
    "--compressed",
    "--max-time",
    "30",
    "-A",
    BROWSER_UA,
    "-H",
    `Accept-Language: ${BROWSER_HEADERS["Accept-Language"]}`,
    url,
  ];
  const { stdout } = await execFileP("curl", args, {
    maxBuffer: 32 * 1024 * 1024,
  });
  if (!stdout || stdout.length === 0) throw new Error("curl returned empty body");
  return stdout;
}

export async function fetchPage(url: string): Promise<string> {
  try {
    return await fetchViaUndici(url);
  } catch (undiciErr) {
    try {
      return await fetchViaCurl(url);
    } catch (curlErr) {
      const a = undiciErr instanceof Error ? undiciErr.message : String(undiciErr);
      const b = curlErr instanceof Error ? curlErr.message : String(curlErr);
      throw new Error(`Fetch failed for ${url}: fetch(${a}); curl(${b})`);
    }
  }
}
