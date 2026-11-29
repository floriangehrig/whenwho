// Worker tests run inside the real Workers runtime (workerd via Miniflare) with a local, per-test D1.
// `npm test` runs them. Test files: test/**/*.test.js. Dev-only: nothing here ships.
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.toml' },
        remoteBindings: false, // never reach Cloudflare (Workers AI) from tests: no login, no usage

        miniflare: {
          // Test-only values: no real email, no bot check, a fixed personal-link key.
          r2Buckets: ['FILES'], // Docs uploads: bound, but off without UPLOADS = 'on' (test/notes.test.js turns it on per call)
          bindings: {
            TEST_MIGRATIONS: migrations,
            TURNSTILE_SECRET: '',
            RESEND_API_KEY: '',
            SITE_URL: 'http://localhost',
            LINK_KEY: 'test-link-key-not-secret',
          },
        },
      }),
    ],
    test: {
      include: ['test/**/*.test.js'],
      setupFiles: ['./test/setup.js'],
    },
  };
});
