#!/usr/bin/env node
// Bundles the watcher CLI into a single portable CJS file (no node_modules needed)
import { build } from "esbuild";
import { writeFileSync, chmodSync } from "fs";

await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  platform: "node",
  target: ["node18"],
  outfile: "dist/watcher.cjs",
  format: "cjs",
  minify: false,
  sourcemap: false,
  external: [],           // bundle everything including commander
  define: {
    "import.meta.url": "__filename",
  },
});

// Make it executable on Unix
try { chmodSync("dist/watcher.cjs", 0o755); } catch {}

console.log("✓ Bundle → dist/watcher.cjs");
