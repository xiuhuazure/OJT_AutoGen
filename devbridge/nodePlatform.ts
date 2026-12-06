import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { Platform } from '../src/platform/types';
import * as n from './nodeFs';

/** Platform used by integration tests and scripts: real files, no UI. */
export function createNodePlatform(appDataDir: string): Platform {
  const secrets = new Map<string, string>();
  const sent: Array<{ title: string; body: string }> = [];
  const platform: Platform & { sentNotifications: typeof sent } = {
    kind: 'node',
    description: 'Node test platform',
    sentNotifications: sent,
    appData: {
      dir: async () => appDataDir,
      read: (name) => n.appDataRead(appDataDir, name),
      write: (name, b) => n.appDataWrite(appDataDir, name, b),
    },
    ws: {
      check: n.checkRoot,
      createRoot: n.createRoot,
      ensureDir: n.ensureDir,
      write: (root, rel, b, overwrite = false) => n.writeAtomic(root, rel, b, overwrite),
      read: n.readFile,
      stat: n.stat,
      list: (root, rel, recursive = false) => n.list(root, rel, recursive),
      rename: n.rename,
      sha256: n.hashFile,
      cleanupTemp: n.removeTempFiles,
      joinAbs: (root, rel) => path.join(root, ...rel.split('/')),
    },
    dialog: {
      pickFolder: async () => null,
      pickFile: async () => null,
      readExternal: async (p) => new Uint8Array(await fs.readFile(p)),
    },
    opener: { open: async () => {}, reveal: async () => {} },
    notify: {
      available: async () => true,
      requestPermission: async () => true,
      send: async (title, body) => {
        sent.push({ title, body });
        return true;
      },
    },
    secrets: {
      available: async () => true,
      set: async (k, v) => void secrets.set(k, v),
      get: async (k) => secrets.get(k) ?? null,
      remove: async (k) => void secrets.delete(k),
    },
    email: {
      available: () => false,
      send: async () => {
        throw new Error('Email not available in tests');
      },
    },
    background: { capabilities: () => ({ tray: false, autostart: false, closedAppReminders: false, note: 'test' }) },
    http: { fetch: (u, i) => fetch(u, i) },
  };
  return platform;
}
