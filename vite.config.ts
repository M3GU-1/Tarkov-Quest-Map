import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import react from "@vitejs/plugin-react";

const host = process.env.TAURI_DEV_HOST;

const DATA_MIME_TYPES: Record<string, string> = {
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function serveAndCopyDataDir(): Plugin {
  let resolvedConfig: ResolvedConfig;

  return {
    name: "serve-and-copy-data-dir",
    configResolved(config) {
      resolvedConfig = config;
    },
    configureServer(server) {
      const dataDir = path.resolve(resolvedConfig.root, "data");
      const dataPrefix = dataDir + path.sep;

      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url;
        if (!rawUrl || (req.method !== "GET" && req.method !== "HEAD")) {
          next();
          return;
        }
        const pathname = rawUrl.split("?")[0];
        if (!pathname.startsWith("/data/")) {
          next();
          return;
        }

        let decodedRel: string;
        try {
          decodedRel = decodeURIComponent(pathname.slice("/data/".length));
        } catch {
          next();
          return;
        }

        const absPath = path.resolve(dataDir, decodedRel);
        if (!absPath.startsWith(dataPrefix)) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }

        fs.stat(absPath, (err, st) => {
          if (err || !st.isFile()) {
            next();
            return;
          }
          const ext = path.extname(absPath).toLowerCase();
          res.setHeader("Content-Type", DATA_MIME_TYPES[ext] ?? "application/octet-stream");
          res.setHeader("Content-Length", String(st.size));
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          fs.createReadStream(absPath).pipe(res);
        });
      });
    },
    closeBundle() {
      if (resolvedConfig.command !== "build") return;
      const srcDir = path.resolve(resolvedConfig.root, "data");
      if (!fs.existsSync(srcDir)) return;
      const outDir = path.resolve(resolvedConfig.root, resolvedConfig.build.outDir);
      const destDir = path.join(outDir, "data");
      fs.cpSync(srcDir, destDir, { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveAndCopyDataDir()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari14",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
