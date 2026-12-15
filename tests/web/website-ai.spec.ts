import { expect, test } from '@playwright/test';
test.use({ channel: 'msedge' });

const story = 'On my first day of on-the-job training at Lean Tech Labs Software Development Services, I attended an online orientation where we introduced ourselves and discussed the projects and tasks that might be assigned to us. This gave me an initial understanding of what to expect during my training.\n\nOne part of the orientation that stood out to me was how approachable Sir David was. He reminded us not to feel nervous or pressured and encouraged us to enjoy learning. His reassurance helped me feel more comfortable as I began my training.\n\nAfter the discussion, I started an initial planning draft for a system improvement. The work was still at an early stage, but beginning the draft helped me appreciate the thought needed before moving into development.\n\nMy main learning for the day was the importance of preparing a clear plan before starting a project. I also learned how a Gantt chart or timeline could help organize activities and track progress. I hope to apply these ideas as I continue working on the system improvement plan.';

async function demo(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your day, documented.' })).toBeVisible();
}

test('AI prose uses separate notes and retains formatting; no real model is called in this test', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; sessionStorage.setItem('ojt-journal-ai-access', 'private-test-session-key-12345'); });
  await page.route('**/api/journal/status', (route) => route.fulfill({ json: { enabled: true } }));
  let sent: Record<string, string> | null = null;
  await page.route('**/api/journal/draft', (route) => { sent = route.request().postDataJSON(); return route.fulfill({ json: { narrative: story } }); });
  await demo(page);
  await page.goto('/#/settings?tab=ai');
  await page.getByLabel('Provider', { exact: true }).selectOption('hosted');
  await page.getByLabel(/I understand my notes are sent/).check();
  await page.getByRole('switch', { name: 'Enable AI drafting', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Website AI · student narrative drafting')).toBeVisible();
  await page.goto('/#/journal/daily?date=2026-12-21');
  await page.getByPlaceholder(/Write naturally/).fill('First day. Online orientation. Introduced ourselves. Discussed possible projects. Started initial planning draft for system improvement.');
  await page.getByLabel('Learnings and discoveries (optional)', { exact: true }).fill('I learned that planning comes before development. A Gantt chart or timeline helps organize activities and track progress.');
  await page.getByLabel('Additional context, challenges or next steps (optional)', { exact: true }).fill('Sir David was approachable. He said not to feel nervous or pressured and to enjoy learning. I felt more comfortable. I hope to apply planning to system improvement.');
  await page.getByRole('button', { name: 'Generate narrative', exact: true }).click();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toHaveText(/^On my first day/);
  await expect(narrative).toContainText('Sir David');
  await expect(page.getByRole('textbox', { name: 'Closing reflection', exact: true })).toContainText('Gantt chart');
  expect(Object.keys(sent!).sort()).toEqual(['activities', 'additionalContext', 'company', 'date', 'learnings']);
  await page.getByText('Read the complete story · 4 paragraphs').click();
  await expect(page.locator('.prosebox p')).toHaveCount(4);
  await narrative.click(); await narrative.press('ControlOrMeta+A');
  const toolbar = page.getByRole('toolbar', { name: 'Journal narrative formatting', exact: true });
  await toolbar.getByRole('button', { name: 'Bold selection', exact: true }).click();
  await toolbar.getByRole('button', { name: 'Italic selection', exact: true }).click();
  await toolbar.getByRole('combobox').selectOption('4');
  await expect(narrative.locator('font[size="4"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Save narrative', exact: true }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Narrative saved.' }).first()).toBeVisible();
  await page.reload();
  await expect(narrative.locator('span[style*="font-weight:bold"]').first()).toBeVisible();
});

test('offline notes are labelled cleanup and contain no fabricated reassurance or learning', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await demo(page);
  await page.goto('/#/journal/daily?date=2026-12-21');
  await page.getByPlaceholder(/Write naturally/).fill('Attended online orientation. Started an initial plan for system improvement.');
  await page.getByRole('button', { name: 'Organize into journal', exact: true }).click();
  await expect(page.getByText(/Offline cleanup draft:/)).toBeVisible();
  const narrative = page.getByRole('textbox', { name: 'Journal narrative', exact: true });
  await expect(narrative).toContainText('I attended');
  await expect(narrative).not.toContainText('Sir David');
  await expect(narrative).not.toContainText('This activity formed part');
  await expect(page.getByRole('textbox', { name: 'Closing reflection', exact: true })).toBeEmpty();
});
