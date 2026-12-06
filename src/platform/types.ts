/**
 * Platform port. Everything that touches the operating system (filesystem,
 * dialogs, notifications, credential store, SMTP) goes through this interface,
 * so services and UI never depend on Tauri, Node, or browser specifics.
 */

export interface RootCheck {
  exists: boolean;
  writable: boolean;
  error?: string;
}

export interface FileEntry {
  path: string; // workspace-relative, forward slashes
  isDir: boolean;
  size: number;
  modified: string;
}

export interface WriteResult {
  size: number;
  sha256: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  security: 'starttls' | 'tls' | 'none';
  username: string;
  fromAddress: string;
}

export interface Platform {
  kind: 'tauri' | 'devbridge' | 'node' | 'browser';
  /** Human readable description of how files are written, shown in the UI. */
  description: string;

  appData: {
    dir(): Promise<string>;
    read(name: string): Promise<Uint8Array | null>;
    write(name: string, bytes: Uint8Array): Promise<void>;
  };

  ws: {
    check(root: string): Promise<RootCheck>;
    createRoot(parent: string, name: string): Promise<string>;
    ensureDir(root: string, rel: string): Promise<void>;
    /** Atomic temp-file + rename. Refuses to overwrite unless `overwrite` is true. */
    write(root: string, rel: string, bytes: Uint8Array, overwrite?: boolean): Promise<WriteResult>;
    read(root: string, rel: string): Promise<Uint8Array>;
    stat(root: string, rel: string): Promise<{ size: number; modified: string; isDir: boolean } | null>;
    list(root: string, rel: string, recursive?: boolean): Promise<FileEntry[]>;
    rename(root: string, from: string, to: string): Promise<void>;
    sha256(root: string, rel: string): Promise<string>;
    cleanupTemp(root: string): Promise<number>;
    joinAbs(root: string, rel: string): string;
  };

  dialog: {
    /** Returns an absolute folder path or null when cancelled. */
    pickFolder(title: string): Promise<string | null>;
    /** Returns an absolute file path for importing a backup, or null. */
    pickFile(title: string, extensions: string[]): Promise<string | null>;
    readExternal(absPath: string): Promise<Uint8Array>;
  };

  opener: {
    open(absPath: string): Promise<void>;
    reveal(absPath: string): Promise<void>;
  };

  notify: {
    available(): Promise<boolean>;
    requestPermission(): Promise<boolean>;
    send(title: string, body: string): Promise<boolean>;
  };

  secrets: {
    available(): Promise<boolean>;
    set(key: string, value: string): Promise<void>;
    get(key: string): Promise<string | null>;
    remove(key: string): Promise<void>;
  };

  email: {
    available(): boolean;
    /** Sends a plain-text reminder email (no attachments). Password read from the credential store by key. */
    send(config: SmtpConfig, secretKey: string, to: string, subject: string, body: string): Promise<void>;
  };

  background: {
    /** Explains honestly whether reminders can fire while minimized or closed. */
    capabilities(): { tray: boolean; autostart: boolean; closedAppReminders: boolean; note: string };
    setAutostart?(enabled: boolean): Promise<boolean>;
    isAutostart?(): Promise<boolean>;
    setCloseToTray?(enabled: boolean): Promise<void>;
  };

  /** Web version only: picked folders lose permission on reload and must be reconnected by a click. */
  access?: {
    pending(): Promise<string[]>;
    reconnect(): Promise<boolean>;
  };

  http: {
    /** fetch that bypasses webview CORS where possible (Tauri http plugin). */
    fetch(url: string, init: RequestInit): Promise<Response>;
  };
}
