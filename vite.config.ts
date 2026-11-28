import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/fred-data": {
        target: "https://fred.stlouisfed.org",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/fred-data/, ""),
      },
    },
  },
});
