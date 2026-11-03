import { fetchTeaser } from "@/lib/supabase/public";
import {
  Faq,
  Features,
  HeatTeaser,
  Hero,
  Pricing,
  SiteFooter,
  SiteHeader,
  Stats,
  WaitlistCta,
} from "@/components/marketing/sections";

// Re-render at most every 5 minutes so tonight's counts stay fresh without
// hitting the database on every visit.
export const revalidate = 300;

export default async function Home() {
  const teaser = await fetchTeaser();
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Hero teaser={teaser} />
        <Stats />
        <Features />
        <HeatTeaser />
        <Pricing />
        <WaitlistCta />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
