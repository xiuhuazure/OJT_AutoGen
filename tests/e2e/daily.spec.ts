import { expect, test } from '@playwright/test';
import { listFiles, resetData, toast, watchErrors, WSPARENT } from './helpers';

test.beforeEach(resetData);

test('real records: onboarding → daily log → confirm → calendar block never adds hours', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByText('Set up my OJT records').click();
  await page.getByLabel('Full name (as it appears on school records)').fill('Test Student');
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Host company').fill('Example Training Co.');
  await page.getByLabel('OJT start date').fill('2026-11-30');
  await page.getByLabel('Schedule takes effect on').fill('2026-11-30');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByPlaceholder('Choose a folder…').fill(WSPARENT);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.demobanner')).toHaveCount(0);

  // daily journal for Tuesday, December 1, 2026
  await page.goto('/#/journal/daily?date=2026-12-01');
  await expect(page.getByRole('heading', { name: 'Tuesday, December 1, 2026' })).toBeVisible();
  await expect(page.getByText('8.0 h', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save attendance' }).click();
  await toast(page, /Attendance saved · 8\.0 h/);

  await page.getByPlaceholder(/Write naturally/).fill('- fixed the navbar on mobile using React and Tailwind\n- the dropdown overlapped the hero; fixed it with z-index\n- learned to test on small screens first');
  await page.getByRole('button', { name: /Organize into journal/ }).click();
  await toast(page, /Journal narrative drafted/);
  const narrative = page.getByLabel('Journal narrative');
  await expect(narrative).not.toHaveValue('');
  expect(await narrative.inputValue()).toMatch(/navbar|navigation/i);

  await page.getByRole('button', { name: /Confirm day/ }).click();
  await toast(page, /Day confirmed/);
  await expect(page.getByRole('button', { name: /Reopen to edit/ })).toBeVisible();
  const files = await listFiles(WSPARENT);
  expect(files.some((f) => /02_Daily_Records\/2026\/Week_01\/2026-12-01\/Daily_Record_v001\.json$/.test(f))).toBeTruthy();
  expect(files.some((f) => /Original_Notes_v001\.txt$/.test(f))).toBeTruthy();

  // block a holiday: zero hours, reminders suppressed
  await page.goto('/#/calendar?date=2026-12-08&month=2026-12-01');
  await page.getByRole('button', { name: 'Block this date' }).click();
  await page.getByLabel('Title').fill('Feast of the Immaculate Conception');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await toast(page, /Dates blocked/);
  await expect(page.locator('.calevent.holiday', { hasText: 'Feast of the Immaculate' }).first()).toBeVisible();

  // hours unchanged on Today (8.0 approved)
  await page.goto('/#/today');
  await expect(page.getByText(/^8\.0 \/ 500/)).toBeVisible();
  expect(errors).toEqual([]);
});
