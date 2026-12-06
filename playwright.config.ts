import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run the real UI in Chromium against the Vite dev server.
 * The dev bridge writes REAL files under test-results/e2e-* so workspace
 * output (versioned DOCX/PDF/XLSX, snapshots, backups) can be asserted on disk.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:1430', viewport: { width: 1440, height: 900 }, trace: 'off' },
  webServer: {
    command: 'npx vite --port 1430 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:1430',
    reuseExistingServer: false,
    timeout: 120_000,
    env: { OJT_DEVBRIDGE_DATA: 'test-results/e2e-appdata' },
  },
});
