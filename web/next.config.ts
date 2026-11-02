import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Stripe SDK is a large Node-only package; keep it out of the bundle and
  // load it at runtime on the server.
  serverExternalPackages: ["stripe"],

  // Fail the build on type errors. Shipping a type error to Vercel is how a
  // route ends up 500ing at runtime instead of failing loudly at build.
  typescript: { ignoreBuildErrors: false },

  poweredByHeader: false,

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
