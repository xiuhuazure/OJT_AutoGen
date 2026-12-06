import type { Platform } from './types';

let current: Platform | null = null;

export function isTauri(): boolean {
  return typeof window !== 'undefined' && !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
}

export async function initPlatform(): Promise<Platform> {
  if (current) return current;
  if (isTauri()) {
    const { createTauriPlatform } = await import('./tauri');
    current = await createTauriPlatform();
  } else if (import.meta.env.DEV) {
    const { createDevBridgePlatform } = await import('./devbridge');
    current = createDevBridgePlatform();
  } else {
    // Hosted web build: IndexedDB + a folder picked with the File System Access API.
    const { createBrowserPlatform } = await import('./browser');
    current = createBrowserPlatform();
  }
  return current;
}

export function setPlatform(p: Platform): void {
  current = p;
}

export function platform(): Platform {
  if (!current) throw new Error('Platform not initialised');
  return current;
}

export type { Platform } from './types';
