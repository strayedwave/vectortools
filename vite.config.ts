import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";

// Tsumiki は未公開パッケージなので、git submodule（vendor/tsumiki）のソースを直接読み込む。
const tsumiki = fileURLToPath(new URL("./vendor/tsumiki/src", import.meta.url));

export default defineConfig({
  plugins: [solid()],
  resolve: {
    alias: [
      {
        find: /^@strayedwave\/tsumiki\/motion$/,
        replacement: `${tsumiki}/motion/index.ts`,
      },
      {
        find: /^@strayedwave\/tsumiki$/,
        replacement: `${tsumiki}/ui/index.ts`,
      },
    ],
  },
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173 },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: {
    environment: "node",
    include: ["src/**/*.test.{js,ts}"],
  },
});
