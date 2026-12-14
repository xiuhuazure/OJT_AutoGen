import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
test.use({ channel: 'msedge' });

test('journal HTML prints with the school header and photos above narrative', async ({ page }) => {
  await page.setContent(readFileSync('tmp/pdfs/journal-layout.html', 'utf8'));
  await expect(page.locator('header img')).toHaveCount(2);
  expect(await page.locator('figure').first().evaluate((el) => el.nextElementSibling?.textContent)).toMatch(/^In Figure 1 shows/);
  await page.pdf({ path: 'tmp/pdfs/journal-tahoma-print.pdf', preferCSSPageSize: true, printBackground: true });
});
