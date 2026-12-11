import { expect, test } from '@playwright/test';

async function steerInBursts(page, key) {
  await page.locator('#arena').focus();
  for (let burst = 0; burst < 4; burst++) {
    let next = Number(await page.locator('#diag-frame').textContent()) + 7;
    await page.keyboard.down(key);
    await expect.poll(async () => Number(await page.locator('#diag-frame').textContent())).toBeGreaterThanOrEqual(next);
    next = Number(await page.locator('#diag-frame').textContent()) + 5;
    await page.keyboard.up(key);
    await expect.poll(async () => Number(await page.locator('#diag-frame').textContent())).toBeGreaterThanOrEqual(next);
  }
}

test('plays a local tug duel with touch controls at narrow widths', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start local match' }).click();
  await expect(page.getByRole('heading', { name: 'Berth arena' })).toBeVisible();
  await expect(page.locator('#match-mode')).toHaveText('Local duel · shared controls');
  await expect(page.locator('#cover')).toBeHidden();
  await page.keyboard.down('d');
  await page.keyboard.down('s');
  await expect(page.locator('#timer')).not.toHaveText('1:15');
  await page.keyboard.up('s');
  await page.keyboard.up('d');
  await page.keyboard.press('/');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('group', { name: 'Amber touch controls' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Teal pulse' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: info.outputPath('spark-buoy-narrow.png'), fullPage: true, animations: 'disabled' });
});

test('two browsers exchange inputs and reconcile confirmed matching state under squall delivery', async ({ browser, page }, info) => {
  await page.goto('/');
  const crossOrigin = await page.request.post('/api/rooms', { data: { profile: 'clear' } });
  expect(crossOrigin.status()).toBe(403);
  await page.getByRole('button', { name: 'Network duel' }).click();
  await page.getByLabel('Network conditions').selectOption('squall');
  await page.getByRole('button', { name: 'Create room' }).click();
  const invite = page.getByRole('link', { name: 'Open invite in a second window' });
  await expect(invite).toBeVisible();
  const rule = await invite.getAttribute('href');
  const other = await browser.newContext();
  try {
    const guest = await other.newPage();
    // This context shares no storage or authentication with the host.
    await guest.goto(new URL(rule, page.url()).href);
    await guest.getByRole('button', { name: 'Join room' }).click();
    await expect(page.locator('#connection')).toHaveText('Amber is connected.');
    await expect(guest.locator('#connection')).toHaveText('Teal is connected.');
    await page.getByText('Rollback inspector', { exact: true }).click();
    await guest.getByText('Rollback inspector', { exact: true }).click();
    await steerInBursts(page, 'd');
    await expect.poll(async () => Number(await guest.locator('#diag-rollbacks').textContent())).toBeGreaterThan(0);
    await steerInBursts(guest, 'ArrowLeft');
    await expect.poll(async () => Number(await page.locator('#diag-rollbacks').textContent())).toBeGreaterThan(0);
    await expect.poll(async () => Number(await page.locator('#diag-loss').textContent())).toBeGreaterThan(0);
    for (const browserPeer of [page, guest]) {
      await expect.poll(async () => Number(await browserPeer.locator('#diag-confirmed').textContent())).toBeGreaterThan(30);
      await expect(browserPeer.locator('#sync-state')).toHaveText(/Matched at frame [1-9]\d*/);
      await expect(browserPeer.locator('#difference')).toBeHidden();
    }
    await page.screenshot({ path: info.outputPath('spark-buoy-desktop.png'), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: 'Leave room' }).click();
    await expect(guest.locator('#connection')).toContainText('absent or has expired');
  } finally { await other.close(); }
});
