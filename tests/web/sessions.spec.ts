import { expect, test } from '@playwright/test';
test.use({ channel: 'msedge' });

test('multiple attendance sessions can be saved and reopened', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible();
  await page.goto('/#/journal/daily?date=2026-12-21');
  await page.getByRole('button', { name: 'Use multiple in / out sessions' }).click();
  await page.getByLabel('Session 1 · Time out').fill('12:00');
  await page.getByLabel('Session 2 · Time in').fill('13:00');
  await page.getByLabel('Session 2 · Time out').fill('17:00');
  await expect(page.getByText('8.0 h', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save attendance', exact: true }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Attendance saved' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update attendance', exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByLabel('Session 1 · Time out')).toHaveValue('12:00');
  await expect(page.getByLabel('Session 2 · Time in')).toHaveValue('13:00');
  await expect(page.getByLabel('Session 2 · Time out')).toHaveValue('17:00');
});
