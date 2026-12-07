import type { NextConfig } from "next";

// Export statique : l'app est un SPA servi par n'importe quel serveur de fichiers
// (ou embarqué dans une webview). Cache Components / Partial Prefetching ne sont
// pas compatibles avec `output: "export"`.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
