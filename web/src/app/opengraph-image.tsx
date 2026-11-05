import { ImageResponse } from "next/og";

// The preview card shown when linedrift.app is shared (texts, X, Discord, iMessage)
// and in some search results.
export const alt = "LineDrift: live NBA & NFL player prop lines";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(160deg, #0b0e13 0%, #10261d 100%)",
          color: "#f2f5f8",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <svg width="76" height="76" viewBox="0 0 28 28">
            <rect width="28" height="28" rx="7" fill="#3df5a0" />
            <path d="M5.5 18.5h6l5-9h6" stroke="#0b0e13" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <circle cx="22.5" cy="9.5" r="2.2" fill="#0b0e13" />
          </svg>
          <span style={{ fontSize: 64, fontWeight: 800, letterSpacing: 2 }}>LINEDRIFT</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <span style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.02 }}>Every prop line. One screen.</span>
          <span style={{ fontSize: 34, color: "#aeb8c4" }}>
            Live NBA &amp; NFL props · no-vig prices · Kalshi · matchup grades
          </span>
        </div>
        <span style={{ fontSize: 30, color: "#3df5a0", fontWeight: 700 }}>linedrift.app</span>
      </div>
    ),
    size,
  );
}
