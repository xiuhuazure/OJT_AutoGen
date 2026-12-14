import { expect, test } from '@playwright/test';
test.use({ channel: 'msedge' });

test('account actions require typed confirmation and reset returns to setup', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible();
  await page.goto('/#/settings?tab=data');
  await page.getByRole('button', { name: 'Delete local account', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm delete', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reset account records', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reset account records', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm reset', exact: true })).toBeDisabled();
  await page.getByLabel('Type RESET to confirm').fill('RESET');
  await page.getByRole('button', { name: 'Confirm reset', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create workspace', exact: true })).toBeVisible({ timeout: 30_000 });
});
