import { expect, type Page } from '@playwright/test';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export const APPDATA = path.resolve('test-results/e2e-appdata');
export const WSPARENT = path.resolve('test-results/e2e-workspaces');

/** Fresh app data + workspace parent for each test (the dev bridge reads per request). */
export async function resetData(): Promise<void> {
  await fs.rm(APPDATA, { recursive: true, force: true });
  await fs.rm(WSPARENT, { recursive: true, force: true });
  await fs.mkdir(APPDATA, { recursive: true });
  await fs.mkdir(WSPARENT, { recursive: true });
}

export async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(d: string) {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) await walk(f);
      else out.push(path.relative(WSPARENT, f).split(path.sep).join('/'));
    }
  }
  await walk(dir);
  return out;
}

export function watchErrors(page: Page): string[] {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  return errs;
}

export async function toast(page: Page, text: string | RegExp) {
  await expect(page.locator('.toast').filter({ hasText: text }).first()).toBeVisible({ timeout: 30_000 });
}
