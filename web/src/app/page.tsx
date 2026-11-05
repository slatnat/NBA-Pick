import { fetchBoard } from "@/lib/supabase/public";
import { AutoRefresh } from "@/components/auto-refresh";
import {
  Faq,
  Features,
  FinalCta,
  Hero,
  LiveBoard,
  Pricing,
  SiteFooter,
  SiteHeader,
  Stats,
} from "@/components/marketing/sections";

// Rebuilt at most once a minute (the collector polls every 15), and the page
// re-fetches itself every minute while open, so the board stays live.
export const revalidate = 60;

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://linedrift.app/#website",
      name: "LineDrift",
      alternateName: ["Line Drift", "linedrift.app"],
      url: "https://linedrift.app/",
    },
    {
      "@type": "Organization",
      "@id": "https://linedrift.app/#org",
      name: "LineDrift",
      alternateName: "Line Drift",
      url: "https://linedrift.app/",
      logo: "https://linedrift.app/icon.svg",
    },
  ],
};

export default async function Home() {
  const board = await fetchBoard();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <AutoRefresh seconds={60} />
      <SiteHeader />
      <main id="main">
        <Hero board={board} />
        <Stats board={board} />
        <LiveBoard board={board} />
        <Features />
        <Pricing />
        <FinalCta />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
