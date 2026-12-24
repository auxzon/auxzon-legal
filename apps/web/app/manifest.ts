import type { MetadataRoute } from "next";

/** Lets people put the app on a phone's home screen. Nothing is kept on the phone for use without a connection. */
export default function manifest(): MetadataRoute.Manifest {
  return { name: "Auxzon Legal", short_name: "Auxzon Legal", start_url: "/", scope: "/", display: "standalone", background_color: "#ffffff", theme_color: "#ffffff",
    icons: [{ src: "/icons/192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/512.png", sizes: "512x512", type: "image/png" }, { src: "/icons/full.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}
