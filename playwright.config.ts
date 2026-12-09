import { defineConfig } from '@playwright/test';

const APP_PORT = 4611;
const FIXTURE_PORT = 4610;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    viewport: { width: 1280, height: 720 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: {
          // Software WebGL, so the suite runs without a GPU.
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
        },
      },
    },
    // Only what's known to differ between browsers; `npx playwright install firefox` first.
    { name: 'firefox', use: { browserName: 'firefox' }, testMatch: 'firefox.spec.ts' },
  ],
  webServer: [
    {
      command: `FIXTURE_PORT=${FIXTURE_PORT} node tests/e2e/fixtureServer.ts`,
      port: FIXTURE_PORT,
      reuseExistingServer: false,
    },
    {
      // The packaged server, as it ships. Its proxy normally refuses loopback targets; the fixtures live there.
      command: `npx vite build && npx vite build --ssr server/main.ts && VRB_ALLOW_PRIVATE=1 PORT=${APP_PORT} node dist/server.js`,
      port: APP_PORT,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
