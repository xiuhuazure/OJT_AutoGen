import { expect, test } from '@playwright/test';
test.use({ channel: 'msedge' });

test('short notes automatically become a long first-person story and refresh after regeneration', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible();
  await page.goto('/#/journal/daily?date=2026-12-21');
  const notes = page.getByPlaceholder(/Write naturally/);
  await notes.fill('First online meet Orientation\nDiscussed about Projects and works to be assigned\nStart the initial draft of planning for the system improvement.');
  await page.getByRole('button', { name: /Organize into journal/ }).click();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toHaveValue(/^I attended my first online orientation meeting/);
  expect((await narrative.inputValue()).split(/\s+/).length).toBeGreaterThan(200);
  await page.getByText('Read the complete story · 4 paragraphs').click();
  await expect(page.locator('.prosebox p')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Save narrative', exact: true })).toBeEnabled();
  await notes.fill('Reviewed the form.\nTested the buttons.\nUpdated the page layout.');
  await page.getByRole('button', { name: /Re-organize note/ }).click();
  await expect(narrative).toHaveValue(/^I reviewed the form/);
});
