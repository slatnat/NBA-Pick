import type { Metadata } from "next";
import "./globals.css";

// Placeholder root layout so the project builds on Vercel from the first
// commit. Step 2 adds fonts (Archivo + IBM Plex Mono via next/font) and the
// site header.
export const metadata: Metadata = {
  title: "Prop Line Ledger",
  description: "Every NBA player prop line, recorded before tip and graded after.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
