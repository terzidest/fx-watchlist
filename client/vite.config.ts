import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const rootEnvDir = fileURLToPath(new URL("../", import.meta.url));
  const env = loadEnv(mode, rootEnvDir, "PORT");
  const server = `http://localhost:${process.env.PORT ?? env.PORT ?? 4000}`;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      proxy: {
        "/api": server,
        "/ws": { target: server, ws: true },
      },
    },
  };
});
