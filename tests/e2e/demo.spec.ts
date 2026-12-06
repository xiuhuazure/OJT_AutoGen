import { expect, test } from '@playwright/test';
import { listFiles, resetData, toast, watchErrors, WSPARENT } from './helpers';

test.beforeEach(resetData);

test('DEMO DATA: Week 1 totals, weekly closing exports versioned documents, demo stays separate', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByPlaceholder('Choose a folder…').fill(WSPARENT);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.locator('.demobanner')).toContainText('DEMO DATA');

  // V4 acceptance: Week 1 = 40.0 / 500 h, 460 remaining, 8%
  await expect(page.getByText('40.0 / 500')).toBeVisible();
  await expect(page.getByText(/460(\.0)? remaining/)).toBeVisible();

  // weekly closing
  await page.goto('/#/reports?week=1');
  await expect(page.getByText('Week 1 · December 14–18, 2026')).toBeVisible();
  await page.getByRole('button', { name: /Close week & export/ }).click();
  await toast(page, /Week 1 documents exported/);
  const files = await listFiles(WSPARENT);
  for (const re of [/Week_01_Weekly_Training_Journal_2026-12-14_to_2026-12-18_v001\.docx$/, /Week_01_Weekly_Training_Journal_.*_v001\.pdf$/, /Week_01_DTR_.*_v001\.xlsx$/, /Week_01_Weekly_Accomplishment_Report_.*_v001\.pdf$/, /Week_01_Weekly_Summary_.*_v001\.docx$/]) {
    expect(files.some((f) => re.test(f)), `missing ${re}`).toBeTruthy();
  }
  expect(files.every((f) => f.includes('_DEMO/'))).toBeTruthy();

  // exporting again creates v002 and keeps v001
  await page.getByRole('tab', { name: 'DTR' }).or(page.getByRole('button', { name: 'DTR', exact: true })).first().click();
  await page.getByRole('button', { name: /^Export$/ }).click();
  await toast(page, /DTR exported/);
  const after = await listFiles(WSPARENT);
  expect(after.some((f) => /_DTR_.*_v002\.pdf$/.test(f))).toBeTruthy();
  expect(after.some((f) => /_DTR_.*_v001\.pdf$/.test(f))).toBeTruthy();

  // leaving demo opens the separate real-records onboarding
  await page.getByRole('button', { name: 'Return to my records' }).click();
  await expect(page.getByText('Set up my OJT records')).toBeVisible();
  expect(errors).toEqual([]);
});
