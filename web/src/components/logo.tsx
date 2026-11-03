/** LineDrift mark: a prop line that drifts from one level to another. */
export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 28 28" fill="none">
      <rect width="28" height="28" rx="7" className="fill-volt-500" />
      <path d="M5.5 18.5h6l5-9h6" stroke="#0b0e13" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22.5" cy="9.5" r="2.2" fill="#0b0e13" />
    </svg>
  );
}

export function Wordmark({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <span translate="no" className="flex items-center gap-2.5 text-fg">
      <LogoMark size={size === "lg" ? 28 : 26} />
      <span className={`font-display font-extrabold uppercase tracking-wide ${size === "lg" ? "text-[26px]" : "text-2xl"}`}>
        LineDrift
      </span>
    </span>
  );
}
