import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Backend origin used for connect-src (REST + websockets). Kept in sync with NEXT_PUBLIC_API_URL.
const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_URL || "https://kamposbackend-001.onrender.com"
).replace(/\/$/, "");
const WS_ORIGIN = API_ORIGIN.replace(/^http/, "ws");

/**
 * Content-Security-Policy.
 * - `unsafe-eval` is only allowed in dev (Next/Turbopack HMR needs it).
 * - Images/media come from Cloudinary (the backend's media host) + blobs (local previews/webcam).
 * - Fonts are self-hosted by next/font, so no external font hosts are required.
 */
const csp = [
  `default-src 'self'`,
  // accounts.google.com/gsi/*: Sign in with Google (button script, its styles,
  // the button iframe and its token check).
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://accounts.google.com/gsi/client`,
  `style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style`,
  `frame-src https://accounts.google.com/gsi/`,
  // Dev-only: picsum.photos + w3schools.com back the demo sample gists'
  // placeholder media (no real backend media exists yet to test against).
  // Never allowed in production — only Cloudinary, the real media host, is.
  // *.giphy.com covers the GIF/sticker picker's media CDN (thumbnails +
  // full-size images both come from Giphy-hosted subdomains, not ours).
  // ik.imagekit.io: ImageKit, the media host new uploads move to (Cloudinary
  // stays listed while older media still lives there).
  `img-src 'self' data: blob: https://res.cloudinary.com https://ik.imagekit.io https://*.giphy.com${isDev ? " https://picsum.photos https://fastly.picsum.photos" : ""}`,
  `media-src 'self' blob: https://res.cloudinary.com https://ik.imagekit.io https://*.giphy.com${isDev ? " https://www.w3schools.com" : ""}`,
  `font-src 'self'`,
  // api.giphy.com: the GIF/sticker picker's search/trending requests.
  // api.cloudinary.com: the browser uploads media straight there (see
  // uploadToCloudinaryDirect) — without it in connect-src the browser
  // silently blocks that XHR, which surfaces as a bare "network error",
  // not a CSP violation, making it look like a connectivity problem.
  // upload.imagekit.io: same story for ImageKit's direct browser uploads.
  `connect-src 'self' ${API_ORIGIN} ${WS_ORIGIN} https://api.giphy.com https://api.cloudinary.com https://res.cloudinary.com https://upload.imagekit.io https://ik.imagekit.io https://*.giphy.com https://accounts.google.com/gsi/`,
  `frame-ancestors 'none'`,
  `base-uri 'self'`,
  `form-action 'self'`,
  `object-src 'none'`,
]
  .join("; ")
  .concat(isDev ? "" : "; upgrade-insecure-requests");

const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Dev only (never shown in production): Next's round "N" badge defaults to the
  // bottom-left corner, which is exactly where the comment box's "+" button sits,
  // so tapping "+" opened the badge's error panel instead. Park it at the top-left.
  devIndicators: { position: "top-left" },

  // Every page in this app reads the session cookie (gateServer/
  // resolveServerAuthState), which makes all of them "dynamic" — Next's
  // client-side Router cache defaults dynamic pages to a 0s TTL (changed
  // from 30s as of v15), meaning even the back button re-runs the full
  // auth-check + data fetch instead of reusing what was already fetched
  // moments ago. 5 minutes matches DEFAULT_CACHE_TTL_MS in dataCache.ts —
  // this app already treats 5 minutes as its feed freshness window, so
  // this doesn't trade away anything reactions/comments/counts don't
  // already cover live over the websocket, or a genuinely new gist doesn't
  // already surface through the separate "new gists" pill regardless.
  experimental: {
    staleTimes: {
      dynamic: 5 * 60,
    },
  },

  // Import `.svg` files as React components (SVGR) under both Turbopack (dev) and webpack (build).
  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },
  webpack(config) {
    config.module.rules.push({
      test: /\.svg$/i,
      use: ["@svgr/webpack"],
    });
    return config;
  },

  // The Spot tab's route used to live at /video before it was renamed to
  // match the product's own name for it. Any link already shared out there
  // — the app's own shareSpot() puts real /video?spot=<id> URLs in front of
  // real people — has to keep working, not 404 the moment this ships. Next
  // forwards query params to the destination automatically (confirmed via
  // its own redirects() docs), so a share link's ?spot=... survives this
  // untouched. 308 (permanent) tells browsers/search engines to cache the
  // redirect rather than re-checking it on every visit.
  async redirects() {
    return [
      {
        source: "/video",
        destination: "/spot",
        permanent: true,
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            // Camera + mic on our own origin only (mic joined camera once
            // Spot's live recording needed real audio, not just a silent
            // clip — see CreateVideoSheet's getUserMedia call); geolocation
            // stays denied, nothing in the app uses it.
            value: "camera=(self), microphone=(self), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
