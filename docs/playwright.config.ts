import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the production build (`npm run build` first). The tests start
 * `astro preview` on port 4322 unless BASE_URL points at a running server.
 * CI needs Chromium for Playwright: `npx playwright install --with-deps chromium`.
 *
 * CI runs the groups below in parallel jobs (.github/workflows/docs.yml): E2E_GROUP=<name>, with --shard for
 * the larger ones. Without E2E_GROUP everything runs.
 */
interface Group {
  testMatch?: RegExp;
  testIgnore?: RegExp[];
  grep?: RegExp;
  grepInvert?: RegExp;
}
const NAMED: Record<string, Group> = {
  // Perlin noise compiles a large shader, slow without a GPU: a job of its own.
  perlin: { testMatch: /explorers-dynamics\.spec\.ts$/, grep: /perlin/i },
  dynamics: { testMatch: /explorers-dynamics\.spec\.ts$/, grepInvert: /perlin/i },
  explorers: { testMatch: /explorers(?!-dynamics)[\w-]*\.spec\.ts$/ },
  pages: { testMatch: /pages[\w-]*\.spec\.ts$/ },
};
// Whatever no named group takes, so a new test file always runs somewhere.
const GROUPS: Record<string, Group> = { ...NAMED, rest: { testIgnore: Object.values(NAMED).map((g) => g.testMatch!) } };
const name = process.env.E2E_GROUP;
const group = name ? GROUPS[name] : {};
if (!group) throw new Error(`E2E_GROUP='${name}' is not one of ${Object.keys(GROUPS).join(', ')}`);

const port = 4322;
const baseURL = process.env.BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: './tests',
  ...group,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  timeout: 60_000,
  use: {
    baseURL,
    // Recording every test is slow: CI records the retry of a failed one.
    trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
    ...devices['Desktop Chrome'],
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: `npx astro preview --port ${port} --ignore-lock`,
        url: `${baseURL}/`,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
