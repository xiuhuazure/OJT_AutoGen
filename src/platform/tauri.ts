import type { Platform, SmtpConfig } from './types';

/**
 * Production desktop platform. All filesystem work happens in narrowly scoped
 * Rust commands (src-tauri/src/workspace.rs) that re-validate every path
 * against the approved workspace root.
 */
export async function createTauriPlatform(): Promise<Platform> {
  const core = await import('@tauri-apps/api/core');
  const { invoke } = core;
  const enc = (s: string) => encodeURIComponent(s);

  const raw = async (cmd: string, args: Record<string, unknown>, bytes?: Uint8Array) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(args)) headers[`x-${k}`] = enc(String(v));
    return invoke(cmd, bytes ?? new Uint8Array(), { headers });
  };
  const toBytes = (v: unknown): Uint8Array => (v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v as number[]));

  let sep = '/';
  try {
    const p = await import('@tauri-apps/api/path');
    sep = p.sep();
  } catch {
    /* default */
  }

  return {
    kind: 'tauri',
    description: 'Desktop app: files are written directly to your chosen workspace folder.',
    appData: {
      dir: () => invoke<string>('app_data_dir'),
      read: async (name) => {
        const r = await invoke<ArrayBuffer | null>('app_data_read', { name });
        return r == null ? null : toBytes(r);
      },
      write: async (name, bytes) => {
        await raw('app_data_write', { name }, bytes);
      },
    },
    ws: {
      check: (root) => invoke('ws_check', { root }),
      createRoot: (parent, name) => invoke('ws_create_root', { parent, name }),
      ensureDir: (root, rel) => invoke('ws_ensure_dir', { root, rel }),
      write: (root, rel, bytes, overwrite = false) => raw('ws_write', { root, rel, overwrite }, bytes) as Promise<{ size: number; sha256: string }>,
      read: async (root, rel) => toBytes(await invoke('ws_read', { root, rel })),
      stat: (root, rel) => invoke('ws_stat', { root, rel }),
      list: (root, rel, recursive = false) => invoke('ws_list', { root, rel, recursive }),
      rename: (root, from, to) => invoke('ws_rename', { root, from, to }),
      sha256: (root, rel) => invoke('ws_sha256', { root, rel }),
      cleanupTemp: (root) => invoke('ws_cleanup_temp', { root }),
      joinAbs: (root, rel) => [root.replace(/[\\/]+$/, ''), ...rel.split('/')].join(sep),
    },
    dialog: {
      pickFolder: async (title) => {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const r = await open({ directory: true, multiple: false, title });
        return typeof r === 'string' ? r : null;
      },
      pickFile: async (title, extensions) => {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const r = await open({ directory: false, multiple: false, title, filters: [{ name: 'Backup', extensions }] });
        return typeof r === 'string' ? r : null;
      },
      readExternal: async (absPath) => toBytes(await invoke('read_external_file', { path: absPath })),
    },
    opener: {
      open: async (p) => {
        const { openPath } = await import('@tauri-apps/plugin-opener');
        await openPath(p);
      },
      reveal: async (p) => {
        const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
        await revealItemInDir(p);
      },
    },
    notify: {
      available: async () => true,
      requestPermission: async () => {
        const n = await import('@tauri-apps/plugin-notification');
        if (await n.isPermissionGranted()) return true;
        return (await n.requestPermission()) === 'granted';
      },
      send: async (title, body) => {
        const n = await import('@tauri-apps/plugin-notification');
        if (!(await n.isPermissionGranted())) return false;
        n.sendNotification({ title, body });
        return true;
      },
    },
    secrets: {
      available: async () => invoke<boolean>('secret_available'),
      set: (key, value) => invoke('secret_set', { key, value }),
      get: (key) => invoke('secret_get', { key }),
      remove: (key) => invoke('secret_delete', { key }),
    },
    email: {
      available: () => true,
      send: (config: SmtpConfig, secretKey, to, subject, body) => invoke('email_send', { config, secretKey, to, subject, body }),
    },
    background: {
      capabilities: () => ({
        tray: true,
        autostart: true,
        closedAppReminders: false,
        note:
          'Reminders fire while OJT AutoGen is open or minimized to the system tray. If you fully quit the app, no reminder can fire until you open it again; due reminders are then reconciled once (no flood of old alerts). Enable "Start with my computer" to keep the tray reminder service running after sign-in.',
      }),
      setAutostart: async (enabled) => {
        const a = await import('@tauri-apps/plugin-autostart');
        if (enabled) await a.enable();
        else await a.disable();
        return a.isEnabled();
      },
      isAutostart: async () => {
        const a = await import('@tauri-apps/plugin-autostart');
        return a.isEnabled();
      },
      setCloseToTray: (enabled) => invoke('set_close_to_tray', { enabled }),
    },
    http: {
      fetch: async (url, init) => {
        const { fetch } = await import('@tauri-apps/plugin-http');
        return fetch(url, init);
      },
    },
  };
}
