import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "sideboardr8r — Modern sideboard matrix",
  description:
    "Plan your Magic: the Gathering sideboard and value each card against the live Modern metagame.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
