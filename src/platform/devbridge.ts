import type { Platform } from './types';

/**
 * Development/E2E platform. The browser talks to a Vite middleware that runs
 * the same Node filesystem implementation used in tests, so files are really
 * written to disk. Only available under `npm run dev`; never in the packaged app.
 */
export function createDevBridgePlatform(): Platform {
  const call = async (cmd: string, args: Record<string, unknown> = {}, body?: Uint8Array): Promise<Response> => {
    const res = await fetch(`/__bridge/${cmd}`, {
      method: 'POST',
      headers: { 'x-args': encodeURIComponent(JSON.stringify(args)), 'content-type': 'application/octet-stream' },
      body: (body ?? new Uint8Array()) as BodyInit,
    });
    if (!res.ok) throw new Error((await res.text()) || `Bridge command ${cmd} failed`);
    return res;
  };
  const json = async <T,>(cmd: string, args: Record<string, unknown> = {}, body?: Uint8Array): Promise<T> => (await call(cmd, args, body)).json() as Promise<T>;
  const bytes = async (cmd: string, args: Record<string, unknown>): Promise<Uint8Array | null> => {
    const r = await call(cmd, args);
    if (r.status === 204) return null;
    return new Uint8Array(await r.arrayBuffer());
  };

  return {
    kind: 'devbridge',
    description: 'Development mode: a local bridge writes real files to the folder path you enter.',
    appData: {
      dir: () => json<string>('app_data_dir'),
      read: (name) => bytes('app_data_read', { name }),
      write: async (name, b) => {
        await call('app_data_write', { name }, b);
      },
    },
    ws: {
      check: (root) => json('ws_check', { root }),
      createRoot: (parent, name) => json('ws_create_root', { parent, name }),
      ensureDir: async (root, rel) => {
        await call('ws_ensure_dir', { root, rel });
      },
      write: (root, rel, b, overwrite = false) => json('ws_write', { root, rel, overwrite }, b),
      read: async (root, rel) => (await bytes('ws_read', { root, rel })) ?? new Uint8Array(),
      stat: (root, rel) => json('ws_stat', { root, rel }),
      list: (root, rel, recursive = false) => json('ws_list', { root, rel, recursive }),
      rename: async (root, from, to) => {
        await call('ws_rename', { root, from, to });
      },
      sha256: (root, rel) => json('ws_sha256', { root, rel }),
      cleanupTemp: (root) => json('ws_cleanup_temp', { root }),
      joinAbs: (root, rel) => `${root.replace(/[\\/]+$/, '')}/${rel}`,
    },
    dialog: {
      // The browser cannot open a native folder dialog that yields a path, so the
      // UI shows a path-entry dialog (see FolderPathDialog) that resolves this.
      pickFolder: (title) =>
        new Promise((resolve) => {
          window.dispatchEvent(new CustomEvent<PickRequestDetail>('ojt:pick-folder', { detail: { title, resolve } }));
        }),
      pickFile: (title) =>
        new Promise((resolve) => {
          window.dispatchEvent(new CustomEvent<PickRequestDetail>('ojt:pick-folder', { detail: { title, file: true, resolve } }));
        }),
      readExternal: async (absPath) => (await bytes('read_external_file', { path: absPath })) ?? new Uint8Array(),
    },
    opener: {
      open: async (p) => {
        await call('open_path', { path: p });
      },
      reveal: async (p) => {
        await call('reveal_path', { path: p });
      },
    },
    notify: {
      available: async () => typeof Notification !== 'undefined',
      requestPermission: async () => {
        if (typeof Notification === 'undefined') return false;
        if (Notification.permission === 'granted') return true;
        return (await Notification.requestPermission()) === 'granted';
      },
      send: async (title, body) => {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
        new Notification(title, { body });
        return true;
      },
    },
    secrets: {
      available: async () => false,
      set: async () => {
        throw new Error('Secure credential storage requires the desktop app (OS keychain). Secrets are never stored by the development bridge.');
      },
      get: async () => null,
      remove: async () => {},
    },
    email: {
      available: () => false,
      send: async () => {
        throw new Error('Email delivery requires the desktop app (SMTP + OS credential store).');
      },
    },
    background: {
      capabilities: () => ({
        tray: false,
        autostart: false,
        closedAppReminders: false,
        note: 'Development browser mode: reminders fire only while this browser tab is open.',
      }),
    },
    http: { fetch: (url, init) => fetch(url, init) },
  };
}

export interface PickRequestDetail {
  title: string;
  file?: boolean;
  resolve: (value: string | null) => void;
}
