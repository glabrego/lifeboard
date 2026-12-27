import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import { defineConfig, type Plugin } from "vitest/config"

const dist = join(import.meta.dirname, "dist")

// Writes the service worker with the list of files it keeps on the device.
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    closeBundle() {
      const files = readdirSync(dist, { recursive: true, encoding: "utf8" })
        .filter((file) => statSync(join(dist, file)).isFile() && file !== "sw.js").sort()
      const hash = createHash("sha256")
      const source = readFileSync(join(import.meta.dirname, "web/src/sw.js"), "utf8")
      for (const file of files) hash.update(file).update(readFileSync(join(dist, file)))
      const build = hash.update(source).digest("hex").slice(0, 12)
      const paths = [ "/", ...files.filter((file) => file !== "index.html").map((file) => `/${file}`) ]

      writeFileSync(join(dist, "sw.js"),
        source.replace("__BUILD__", JSON.stringify(build)).replace("__FILES__", JSON.stringify(paths)))
    }
  }
}

export default defineConfig({
  root: "web",
  cacheDir: join(import.meta.dirname, "node_modules/.vite"),
  plugins: [ svelte(), serviceWorker() ],
  // Fonts and images stay as files: the security policy doesn't allow inline fonts.
  build: { outDir: dist, emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:3000" } },
  test: { environment: "node", include: [ "test/**/*.test.ts" ] }
})
