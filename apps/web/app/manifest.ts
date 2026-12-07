import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Trevlora",
    short_name: "Trevlora",
    description: "Non-custodial milestone escrow on Stellar",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#059669",
  };
}
