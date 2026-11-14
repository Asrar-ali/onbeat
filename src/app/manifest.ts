import type { MetadataRoute } from "next";
import { APP_DESCRIPTION } from "@/lib/app-description";

// The dark theme's --ground (globals.css). A manifest can't switch with the colour scheme, and a bright
// splash screen hurts a dark-mode user far more than a dark one does a light-mode user, so the splash is dark.
// (The page's own <meta name="theme-color"> follows the scheme once it has loaded.)
const GROUND = "#101826";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "OnBeat",
    short_name: "OnBeat",
    description: APP_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: GROUND,
    theme_color: GROUND,
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
