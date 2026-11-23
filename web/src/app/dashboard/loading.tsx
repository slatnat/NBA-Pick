/** Shown instantly while the board loads, instead of a frozen page. */
export default function DashboardLoading() {
  return (
    <main id="main" aria-busy="true" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <p className="sr-only" role="status">Loading the board…</p>
      <div aria-hidden="true" className="animate-pulse">
        <div className="h-40 rounded-[18px] border border-ink-700 bg-ink-850" />
        <div className="mt-5 h-12 rounded-[14px] bg-ink-850" />
        <div className="mt-6 h-6 w-56 rounded bg-ink-850" />
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3.5">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-64 rounded-card border border-ink-700 bg-ink-850" />
          ))}
        </div>
      </div>
    </main>
  );
}
