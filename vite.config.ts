import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * The app is a static SPA. There is no server code in this repository and no
 * external API is called: the backend arrives in Step 1.2 (control plane).
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    // Unit tests only: end-to-end coverage lives in tests/e2e and runs in Playwright.
    css: false,
    restoreMocks: true,
    // Values used by modules that read the validated config at import time.
    env: {
      VITE_APP_ENV: 'development',
      VITE_SITES_ROOT_DOMAIN: 'sites.example.com',
      VITE_DASHBOARD_URL: 'http://localhost:5173',
    },
  },
});
