import { build as viteBuild } from "vite";
import { build as esbuild } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

// ── Step 1: Build the React client with Vite ────────────────────────────────
console.log("[build] Building client with Vite...");
await viteBuild();
console.log("[build] Client build complete → dist/public");

// ── Step 2: Bundle the Express server with esbuild ──────────────────────────
console.log("[build] Bundling server with esbuild...");
await esbuild({
  entryPoints: [path.join(root, "server/index.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: path.join(root, "dist/index.cjs"),
  // Keep node_modules external so native modules (playwright, mongoose) work
  packages: "external",
  // Resolve the @shared path alias used throughout the codebase
  alias: {
    "@shared": path.join(root, "shared"),
  },
  tsconfig: path.join(root, "tsconfig.json"),
  // Source maps for easier production debugging
  sourcemap: true,
  logLevel: "info",
  external: [
    // server/vite.ts is dev-only (imported only when NODE_ENV !== "production").
    // Its vite.config import uses Replit top-level await plugins which are
    // incompatible with CJS output — mark both as external to skip bundling.
    "../vite.config",
    "./vite",
  ],
});
console.log("[build] Server bundle complete → dist/index.cjs");
console.log("[build] Build finished successfully.");
