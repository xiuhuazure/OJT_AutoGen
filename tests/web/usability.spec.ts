import { expect, test } from '@playwright/test';

test.use({ channel: 'msedge' });

test('daily focus is clear, persists, and fits a phone', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible();
  await page.getByRole('button', { name: /2 · Capture the work/ }).click();
  await expect(page.locator('#quick-notes')).toBeFocused();
  await page.getByRole('button', { name: 'Show full dashboard' }).click();
  await expect(page.locator('.dashboard-metrics')).toBeVisible();
  await page.reload();
  await expect(page.locator('.dashboard-metrics')).toBeVisible();
  await page.screenshot({ path: 'test-results/usability-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/usability-mobile.png', fullPage: true });
  expect(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; }).map((el) => `${el.tagName}.${el.className}`).slice(0, 20))).toEqual([]);
});
