import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(() => {
  const envFile = new URL("../.env", import.meta.url);
  const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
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
