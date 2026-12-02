import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
  server: { port: 5179, strictPort: true },
  preview: { port: 5180, strictPort: true },
});
