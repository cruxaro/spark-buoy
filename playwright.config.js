import { defineConfig } from '@playwright/test';

const port = '8180';
const baseURL = 'http://127.0.0.1:' + port;
export default defineConfig({
  testDir: './browser',
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL, channel: 'chrome', viewport: { width: 1440, height: 920 }, trace: 'retain-on-failure',
    launchOptions: { args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] },
  },
  webServer: { command: 'node server.js', env: { SPARK_BUOY_PORT: port }, url: baseURL },
});
