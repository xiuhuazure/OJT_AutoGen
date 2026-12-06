import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page): string[] {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  return errs;
}

async function toast(page: Page, text: RegExp) {
  await expect(page.locator('.toast').filter({ hasText: text }).first()).toBeVisible({ timeout: 30_000 });
}

async function demoWeekOne(page: Page) {
  await page.goto('/');
  await page.getByText('Explore with DEMO DATA').click();
  await page.getByRole('button', { name: 'Browse' }).click();
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.locator('.demobanner').first()).toContainText('DEMO DATA');
  await expect(page.getByText('40.0 / 500')).toBeVisible();
  await page.goto('/#/reports?week=1');
  await page.getByRole('button', { name: /Close week & export/ }).click();
  await toast(page, /Week 1 documents exported/);
}

const EXPECTED = [/Week_01_Weekly_Training_Journal_.*_v001\.docx$/, /Week_01_Weekly_Training_Journal_.*_v001\.pdf$/, /Week_01_DTR_.*_v001\.xlsx$/, /Week_01_Weekly_Accomplishment_Report_.*_v001\.pdf$/];

test('browser without folder access: browser storage, data survives a reload', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  const errors = watchErrors(page);
  await demoWeekOne(page);
  const keys: string[] = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('ojt-autogen');
    r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAllKeys(); q.onsuccess = () => res(q.result.map(String)); };
  }));
  for (const re of EXPECTED) expect(keys.some((k) => re.test(k)), `missing ${re}`).toBeTruthy();
  expect(keys.every((k) => k.includes('_DEMO'))).toBeTruthy();

  // opening a document downloads it
  await page.goto('/#/files');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Open', exact: true }).first().click();
  expect((await dl).suggestedFilename()).toMatch(/^Week_01_.*_v001\.(pdf|docx|xlsx)$/);
  // a folder cannot be opened by a browser: the student gets a clear explanation instead
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await toast(page, /Workspace ZIP/);

  await page.reload();
  await expect(page.locator('.demobanner').first()).toBeVisible();
  await page.goto('/#/today');
  await expect(page.getByText('40.0 / 500')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Chrome/Edge folder access: documents are written into the picked folder', async ({ page }) => {
  // Stand-in for the native folder picker: an origin-private folder with the same API.
  await page.addInitScript(() => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle('Documents', { create: true });
    };
  });
  const errors = watchErrors(page);
  await demoWeekOne(page);
  const files: string[] = await page.evaluate(async () => {
    const out: string[] = [];
    type D = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const walk = async (d: D, p: string) => {
      for await (const [n, h] of d.entries()) {
        if (h.kind === 'directory') await walk(h as D, `${p}${n}/`);
        else out.push(`${p}${n}`);
      }
    };
    await walk((await (await navigator.storage.getDirectory()).getDirectoryHandle('Documents')) as D, '');
    return out;
  });
  for (const re of EXPECTED) expect(files.some((k) => re.test(k)), `missing ${re}`).toBeTruthy();
  expect(files.some((f) => /99_Backups_and_Manifests\/.*\.json$/.test(f))).toBeTruthy();
  expect(errors).toEqual([]);
});
