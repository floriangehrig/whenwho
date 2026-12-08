// Browser end-to-end tests (`npm run e2e`): the real page against a local Worker with its own database and a
// mail catcher (e2e/serve.mjs). Uses an installed Chromium-based browser (no download): Brave on this Mac, or set
// E2E_BROWSER to another browser binary.
import { defineConfig } from '@playwright/test';
import { PORT, SITE_PORTS, WORKERS } from './e2e/serve-ports.mjs';

const BROWSER = process.env.E2E_BROWSER || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000, // a busy machine (other builds) pushes long flows past 30 s; passing tests take no longer
  // Spec files run side by side, each worker against its own server (e2e/serve-ports.mjs); tests inside one file
  // stay in order. E2E_WORKERS=1 for a serial run.
  workers: WORKERS,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    launchOptions: { executablePath: BROWSER },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  outputDir: '.e2e-results',
  webServer: SITE_PORTS.map((port) => ({
    command: 'node e2e/serve.mjs',
    env: { E2E_PORT: String(port) },
    url: `http://localhost:${port}/api/config`,
    reuseExistingServer: false,
    timeout: 180_000, // the first run after a new migration builds the database (about a minute)
  })),

});
