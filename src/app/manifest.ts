import type { MetadataRoute } from "next";

// The light theme's --ground (globals.css), the colour the page starts in. A manifest can't switch
// with the colour scheme, so dark-mode phones see this for the moment before the page paints.
const GROUND = "#eef1f4";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "OnBeat",
    short_name: "OnBeat",
    description: "Suggested spoken replies for people who communicate by typing.",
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
