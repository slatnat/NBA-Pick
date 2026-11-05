import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Self-hosted from @fontsource packages: the build never depends on reaching
// Google Fonts, and no visitor request goes to Google either.
const barlow = localFont({
  src: [
    { path: "../../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2", weight: "600" },
    { path: "../../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2", weight: "700" },
    { path: "../../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2", weight: "800" },
  ],
  variable: "--font-barlow",
  display: "swap",
});
const inter = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});
const jetbrains = localFont({
  src: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains",
  display: "swap",
});

const DESCRIPTION =
  "LineDrift tracks every NBA and NFL player prop on FanDuel as it moves, prices it without the vig, and puts Kalshi's price and a matchup grade beside it.";

export const metadata: Metadata = {
  metadataBase: new URL("https://linedrift.app"),
  title: { default: "LineDrift: live NBA & NFL prop lines", template: "%s · LineDrift" },
  description: DESCRIPTION,
  applicationName: "LineDrift",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://linedrift.app",
    siteName: "LineDrift",
    title: "LineDrift: live NBA & NFL prop lines",
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: "LineDrift: live NBA & NFL prop lines", description: DESCRIPTION },
  // Search Console ownership check. Paste the code Google gives you into
  // GOOGLE_SITE_VERIFICATION in Vercel (the content="..." part of its meta tag).
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
};

export const viewport: Viewport = {
  themeColor: "#0b0e13",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${barlow.variable} ${inter.variable} ${jetbrains.variable}`}>
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-volt-500 focus:px-4 focus:py-2.5 focus:font-bold focus:text-ink-950"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
