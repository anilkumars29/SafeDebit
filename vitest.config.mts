import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: { include: ["**/*.test.ts"], exclude: ["node_modules", ".next"], testTimeout: 300_000, setupFiles: ["./scripts/block-sarvam.mjs"] },
});
