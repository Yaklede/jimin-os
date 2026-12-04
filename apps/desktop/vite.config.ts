import react from "@vitejs/plugin-react";
import { readFile } from "node:fs/promises";
import { defineConfig } from "vitest/config";

const serverTarget =
  process.env.JIMIN_API_DEV_TARGET ?? "https://localhost:8443";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "local-project-parity-snapshot",
      configureServer(server) {
        const snapshotPath = process.env.JIMIN_PROJECT_PARITY_SNAPSHOT;
        if (
          process.env.VITE_DESIGN_PREVIEW !== "1" ||
          !snapshotPath ||
          server.config.server.host !== "127.0.0.1"
        )
          return;
        server.middlewares.use(
          "/__project-parity-snapshot",
          (request, response) => {
            if (
              request.method !== "GET" ||
              request.socket.remoteAddress !== "127.0.0.1" ||
              !/^127\.0\.0\.1:\d+$/u.test(request.headers.host ?? "") ||
              request.headers["sec-fetch-site"] !== "same-origin"
            ) {
              response.writeHead(404).end();
              return;
            }
            void readFile(snapshotPath, "utf8").then(
              (snapshot) => {
                response
                  .writeHead(200, {
                    "Content-Type": "application/json; charset=utf-8",
                    "Cache-Control": "no-store",
                    "Cross-Origin-Resource-Policy": "same-origin",
                  })
                  .end(snapshot);
              },
              () => response.writeHead(404).end(),
            );
          },
        );
      },
    },
  ],
  server: {
    watch: {
      ignored: ["**/src-tauri/**"],
    },
    port: 1420,
    strictPort: true,
    proxy: {
      "/server": {
        target: serverTarget,
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/server/, ""),
      },
    },
  },
  preview: {
    port: 1421,
    strictPort: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
