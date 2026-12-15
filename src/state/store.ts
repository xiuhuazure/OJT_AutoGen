/**
 * App state: the opened services bundle, the active mode (real records vs.
 * the separate DEMO DATA database), a revision counter that re-renders views
 * after any mutation, and toasts.
 */
import { create } from 'zustand';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { initPlatform } from '@/platform';
import type { Platform } from '@/platform/types';
import { openServices, DB_FILES, type AppMode, type AppServices } from '@/services/app/services';
import { freshAccount, type AccountAction } from '@/services/app/account';
import { setHostedAccessKey } from '@/services/ai/hosted';
import { setPdfEngine, browserPdfEngine } from '@/services/documents/render/pdf';
import { appNow } from '@/services/app/context';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

interface AppState {
  phase: 'booting' | 'error' | 'onboarding' | 'ready';
  error: string | null;
  platform: Platform | null;
  s: AppServices | null;
  rev: number;
  toasts: Toast[];
  boot: () => Promise<void>;
  openMode: (mode: AppMode) => Promise<void>;
  resetAccount: (action: AccountAction, confirmation: string) => Promise<void>;
  finishOnboarding: () => void;
  bump: () => void;
  toast: (text: string, kind?: Toast['kind']) => void;
}

const UI_STATE = 'ui_state.json';
let toastId = 0;

async function readUiState(p: Platform): Promise<{ mode: AppMode }> {
  try {
    const b = await p.appData.read(UI_STATE);
    if (b) return JSON.parse(new TextDecoder().decode(b));
  } catch {
    /* first run */
  }
  return { mode: 'real' };
}

export const useApp = create<AppState>((set, get) => ({
  phase: 'booting',
  error: null,
  platform: null,
  s: null,
  rev: 0,
  toasts: [],

  async boot() {
    try {
      const platform = await initPlatform();
      setPdfEngine(await browserPdfEngine());
      set({ platform });
      const { mode } = await readUiState(platform);
      await get().openMode(mode);
    } catch (e) {
      set({ phase: 'error', error: (e as Error).message });
    }
  },

  async openMode(mode) {
    const platform = get().platform!;
    const prev = get().s;
    if (prev) {
      prev.reminders.stop();
      stopClock();
      await prev.db.flush();
      prev.db.close();
    }
    const s = await openServices(platform, mode, { locateFile: () => wasmUrl });
    await platform.appData.write(UI_STATE, new TextEncoder().encode(JSON.stringify({ mode })));
    const ready = !!s.repo.profile() && !!s.repo.placement()?.start_date && !!s.ws.root();
    set({ s, phase: ready ? 'ready' : 'onboarding', rev: get().rev + 1 });
    if (ready) startBackground(s);
  },

  finishOnboarding() {
    const s = get().s!;
    set({ phase: 'ready', rev: get().rev + 1 });
    startBackground(s);
  },

  async resetAccount(action, confirmation) {
    if (confirmation !== (action === 'reset' ? 'RESET' : 'DELETE')) throw new Error('Type the confirmation exactly.');
    const s = get().s!;
    const platform = get().platform!;
    const replacement = await freshAccount(s.repo, action, () => wasmUrl);
    const backup = await s.backup.backupDatabase('manual');
    if (!backup.verified) throw new Error('Backup verification failed. Your records were not cleared.');
    if (action === 'delete' && s.mode === 'real') {
      setHostedAccessKey('');
      const email = s.repo.db.get<{ secret_ref: string }>('SELECT secret_ref FROM email_provider_settings WHERE id=1');
      for (const key of new Set([s.repo.aiSettings().secretRef || 'ojt-autogen/ai-api-key', email?.secret_ref || 'ojt-autogen/smtp-password'])) await platform.secrets.remove(key);
    }
    s.reminders.stop();
    stopClock();
    const previous = s.db.exportBytes();
    await s.db.flush();
    s.db.close();
    set({ s: null, phase: 'booting' });
    try {
      await platform.appData.write(DB_FILES[s.mode], replacement);
      await get().openMode(s.mode);
      get().toast(action === 'reset' ? 'Records reset. Your profile and placement are kept. Choose a workspace to start again.' : 'Local profile and records deleted. You can start a new profile.', 'success');
    } catch (error) {
      await platform.appData.write(DB_FILES[s.mode], previous);
      await get().openMode(s.mode);
      throw error;
    }
  },

  bump() {
    set({ rev: get().rev + 1 });
  },

  toast(text, kind = 'info') {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), kind === 'error' ? 7000 : 3500);
  },
}));

/**
 * Pages read the time when they render. Re-render when the date or the part of
 * the day changes (morning / afternoon / evening), so a page left open never
 * shows yesterday or a stale greeting.
 */
let clockTimer: ReturnType<typeof setInterval> | null = null;
function stopClock() {
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = null;
}
function startClock(s: AppServices) {
  stopClock();
  const key = () => {
    const n = appNow(s.repo);
    return `${n.date}|${n.minutes < 12 * 60 ? 'am' : n.minutes < 18 * 60 ? 'pm' : 'eve'}`;
  };
  let last = key();
  clockTimer = setInterval(() => {
    const k = key();
    if (k !== last) {
      last = k;
      useApp.getState().bump();
    }
  }, 30_000);
}

function startBackground(s: AppServices) {
  startClock(s);
  s.reminders.onChange = () => useApp.getState().bump();
  s.reminders.start(60_000);
  // daily verified database backup, never blocking the UI
  void s.backup.autoBackupIfDue().catch(() => undefined);
  void s.ws.writeManifest().catch(() => undefined);
}

/** The opened services (only call inside the ready app). Subscribes to revisions. */
export function useServices(): AppServices {
  useApp((st) => st.rev);
  return useApp.getState().s!;
}

/** Run a mutation: errors become toasts, success bumps the revision. */
export async function act<T>(fn: () => T | Promise<T>, success?: string): Promise<T | undefined> {
  const st = useApp.getState();
  try {
    const r = await fn();
    st.bump();
    if (success) st.toast(success, 'success');
    return r;
  } catch (e) {
    st.toast((e as Error).message || String(e), 'error');
    st.bump();
    return undefined;
  }
}
