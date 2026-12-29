/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// En développement, l'API Django (port 8000) est servie sous la même origine que l'interface : le
// cookie de session et le jeton CSRF se comportent comme en production, derrière nginx.
// Port 8000 déjà pris par un autre projet : UGP_API=http://127.0.0.1:8001 npm run dev
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": process.env.UGP_API ?? "http://127.0.0.1:8000" } },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    css: false,
  },
});
