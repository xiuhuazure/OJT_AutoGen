import { defineConfig } from '@playwright/test';

/** Tests the hosted web build (dist/) as deployed to Cloudflare Pages: no dev bridge, no Rust. */
export default defineConfig({
  testDir: 'tests/web',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:1440', viewport: { width: 1440, height: 900 }, trace: 'off' },
  webServer: {
    command: 'npx vite build && npx vite preview --port 1440 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:1440',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
