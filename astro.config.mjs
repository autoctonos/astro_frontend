import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import node from "@astrojs/node";
import tailwindcss from "@tailwindcss/vite";
import { execSync } from "node:child_process";

/**
 * Commit desplegado (corto), para el footer junto a la versión de `src/lib/version.ts`.
 * Sale de Vercel (`VERCEL_GIT_COMMIT_SHA`), de `BUILD_SHA` (Docker) o de git local.
 */
function commitDelBuild() {
  let sha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.BUILD_SHA || "";
  if (!sha) {
    try {
      sha = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      sha = "";
    }
  }
  return sha.slice(0, 7);
}

const adapter =
  process.env.ASTRO_ADAPTER === "node" ? node({ mode: "standalone" }) : vercel();

export default defineConfig({
  output: "server",
  adapter,
  server: { allowedHosts: [".trycloudflare.com"] },
  integrations: [react()],
  vite: {
    define: { __APP_COMMIT__: JSON.stringify(commitDelBuild()) },
    plugins: [tailwindcss()],
    resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  },
});
