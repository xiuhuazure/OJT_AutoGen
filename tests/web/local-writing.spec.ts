import { expect, test } from '@playwright/test';
test.use({ channel: 'msedge' });
async function demo(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible({ timeout: 25_000 });
}

test('regenerating presentation prep expands interleaved shorthand into three saved paragraphs', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await demo(page);
  await page.goto('/#/journal/daily?date=2026-12-21');
  const notes = page.getByPlaceholder(/Write naturally/);
  await notes.fill('Polishing the prototype.');
  await page.getByRole('button', { name: 'Generate narrative', exact: true }).click();
  await notes.fill('Polishing the prototype. Polishing the Google Deck Slides. Finalizing the Google Deck Slides. Finalizing the prototype. And finalizing the script on how to present it.');
  await page.getByRole('button', { name: 'Regenerate narrative', exact: true }).click();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toContainText('I worked on polishing and finalizing the prototype.');
  await expect(narrative).toContainText('I worked on polishing and finalizing the Google Slides deck.');
  await expect(narrative).toContainText('I also worked on finalizing the script');
  await expect(page.getByRole('button', { name: 'Regenerate narrative', exact: true })).toBeEnabled();
  await page.reload();
  const story = page.getByText(/Read the complete story/);
  await expect(story).toBeVisible();
  await story.click();
  await expect(page.locator('.prosebox p')).toHaveCount(3);
});


test('local writer develops first-person paragraphs, keeps reflections and supports editing without AI requests', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  const aiRequests: string[] = [];
  page.on('request', (request) => { if (/api\/journal|anthropic|openai|workers-ai/.test(request.url())) aiRequests.push(request.url()); });
  await demo(page);
  await page.goto('/#/journal/daily?date=2026-12-21');
  await page.getByPlaceholder(/Write naturally/).fill('First online meet Orientation\nDiscussed about projects and works to be assigned\nStart the initial draft of planning for the system improvement.');
  await page.getByLabel('Learnings and discoveries (optional)', { exact: true }).fill('Planning comes before development. Gantt charts help organize activities.');
  await page.getByLabel('Additional context, challenges or next steps (optional)', { exact: true }).fill('Sir David said we could ask questions about the assigned work.');
  await page.getByRole('button', { name: 'Generate narrative', exact: true }).click();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toContainText('I attended my first online orientation');
  await expect(narrative).toContainText('I started an initial plan');
  await expect(narrative).toContainText('Sir David said');
  await expect(page.getByRole('textbox', { name: 'Closing reflection', exact: true })).toContainText('I learned that planning comes before development');
  await page.getByText(/Read the complete story/).click();
  await expect(page.locator('.prosebox p')).toHaveCount(4);
  await narrative.click(); await narrative.press('ControlOrMeta+A');
  const toolbar = page.getByRole('toolbar', { name: 'Journal narrative formatting', exact: true });
  await toolbar.getByRole('button', { name: 'Bold selection', exact: true }).click();
  const refreshDrafts = page.getByRole('button', { name: 'Refresh unedited drafts', exact: true });
  await expect(refreshDrafts).toBeDisabled();
  await page.getByRole('button', { name: 'Save narrative', exact: true }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Narrative saved.' }).first()).toBeVisible();
  await expect(refreshDrafts).toBeEnabled();
  await page.reload();
  await expect(narrative.locator('span[style*="font-weight:bold"]').first()).toBeVisible();
  await page.goto('/#/settings?tab=ai');
  await expect(page.getByText('Local · no AI', { exact: true })).toBeVisible();
  await expect(page.getByLabel('API key', { exact: true })).toHaveCount(0);
  expect(aiRequests).toEqual([]);
});

test('sparse notes stay honest without invented learning or supervisor comments', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await demo(page);
  await page.goto('/#/journal/daily?date=2026-12-21');
  await page.getByPlaceholder(/Write naturally/).fill('Attended online orientation. Started an initial plan for system improvement.');
  await page.getByRole('button', { name: 'Generate narrative', exact: true }).click();
  await expect(page.getByText(/Drafted on your device using writing rules/)).toBeVisible();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toContainText('I attended');
  await expect(narrative).not.toContainText('Sir David');
  await expect(narrative).not.toContainText('This activity formed part');
  await expect(page.getByRole('textbox', { name: 'Closing reflection', exact: true })).toBeEmpty();
});

test('the compound planning note reads as a connected account with the reaction in the reflection', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await demo(page);
  await page.goto('/#/journal/daily?date=2026-12-21');
  await page.getByPlaceholder(/Write naturally/).fill('We were creating a project plan for the whole 500 hours of OJT and establishing our roles, objectives, goals, and milestones for this OJT and assigning the project.');
  await page.getByLabel('Additional context, challenges or next steps (optional)', { exact: true }).fill('I felt accomplished today.');
  await page.getByLabel('Learnings and discoveries (optional)', { exact: true }).fill('I learned that that planning is very important step for creating a system.');
  await page.getByRole('button', { name: 'Generate narrative', exact: true }).click();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toContainText('working with the group on a project plan that would cover all 500 hours');
  await expect(narrative).toContainText('working out our roles and deciding what we wanted to achieve');
  await expect(narrative).toContainText('setting milestones and working out the project assignment');
  await expect(narrative).not.toContainText('I felt accomplished');
  await expect(page.getByRole('textbox', { name: 'Closing reflection', exact: true })).toHaveText('I felt accomplished today. I also learned that planning is a very important step in creating a system.');
  await page.getByText(/Read the complete story/).click();
  await expect(page.locator('.prosebox p')).toHaveCount(4);
});
