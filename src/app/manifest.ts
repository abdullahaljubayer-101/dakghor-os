import type { MetadataRoute } from "next"

/** Name and icons used when DakghorOS is added to a phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DakghorOS",
    short_name: "DakghorOS",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#111111",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  }
}
