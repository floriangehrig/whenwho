// Browser end-to-end tests (`npm run e2e`): the real page against a local Worker with its own database and a
// mail catcher (e2e/serve.mjs). Uses an installed Chromium-based browser (no download): Brave on this Mac, or set
// E2E_BROWSER to another browser binary.
import { defineConfig } from '@playwright/test';
import { PORT } from './e2e/serve-ports.mjs';

const BROWSER = process.env.E2E_BROWSER || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    launchOptions: { executablePath: BROWSER },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  outputDir: '.e2e-results',
  webServer: {
    command: 'node e2e/serve.mjs',
    url: `http://localhost:${PORT}/api/config`,
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
