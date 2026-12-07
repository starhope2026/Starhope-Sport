import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => ({
  resolve: {
    alias: {
      // `vite --mode mock` memakai data tiruan (untuk uji coba tanpa Supabase).
      "@api": resolve(import.meta.dirname, mode === "mock" ? "src/admin/api.mock.js" : "src/admin/api.js"),
      "@store-api": resolve(import.meta.dirname, mode === "mock" ? "src/store/api.mock.js" : "src/store/api.js"),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        admin: resolve(import.meta.dirname, "admin/index.html"),
      },
    },
  },
}));
