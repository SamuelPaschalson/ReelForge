import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // 127.0.0.1, not "localhost": the API binds IPv4 only, and on Windows
        // "localhost" tries IPv6 (::1) first, causing refused-connection spam.
        // Local API by default; VITE_API_PROXY=https://api.rindrow.com to develop against live.
        target: process.env.VITE_API_PROXY || 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
});
