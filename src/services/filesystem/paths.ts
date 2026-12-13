/**
 * Filename and relative-path safety. User-entered text is never used directly
 * as a path: every segment is sanitized and every relative path is validated
 * to stay inside the approved workspace. The Rust layer re-validates.
 */

const WINDOWS_RESERVED = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

// eslint-disable-next-line no-control-regex
const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

/**
 * Turn arbitrary text into a safe single filename segment for Windows, macOS and Linux.
 * Spaces become underscores; diacritics are stripped; length is bounded.
 */
export function sanitizeSegment(input: string, fallback = 'untitled', maxLength = 80): string {
  let s = (input ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '');
  s = s.replace(INVALID_CHARS, '_').replace(/\s+/g, '_');
  s = s.replace(/[^A-Za-z0-9._\-()]/g, '_');
  s = s.replace(/_+/g, '_').replace(/^[._\-]+/, '').replace(/[._\s]+$/, '');
  if (s.length > maxLength) s = s.slice(0, maxLength).replace(/[._]+$/, '');
  if (!s || s === '.' || s === '..') s = fallback;
  const base = s.split('.')[0].toUpperCase();
  if (WINDOWS_RESERVED.has(base)) s = `_${s}`;
  return s;
}

/** Sanitize a filename while preserving a (sanitized, lowercase) extension. */
export function sanitizeFilename(name: string, fallback = 'file'): string {
  const trimmed = (name ?? '').trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot > 0 && dot < trimmed.length - 1) {
    const ext = trimmed.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
    const base = sanitizeSegment(trimmed.slice(0, dot), fallback, 70);
    return ext ? `${base}.${ext}` : base;
  }
  return sanitizeSegment(trimmed, fallback);
}

export class UnsafePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafePathError';
  }
}

/**
 * Validate a workspace-relative path. Rejects absolute paths, drive prefixes,
 * UNC paths, traversal, null bytes, reserved names and invalid characters.
 * Returns the normalized forward-slash path.
 */
export function assertSafeRelativePath(rel: string): string {
  if (typeof rel !== 'string' || rel.length === 0) throw new UnsafePathError('Empty path.');
  if (rel.includes('\0')) throw new UnsafePathError('Path contains a null byte.');
  if (rel.length > 400) throw new UnsafePathError('Path is too long.');
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm) || norm.startsWith('//')) {
    throw new UnsafePathError('Absolute paths are not allowed inside the workspace.');
  }
  const parts = norm.split('/').filter((p) => p.length > 0);
  if (parts.length === 0) throw new UnsafePathError('Empty path.');
  for (const p of parts) {
    if (p === '..' || p === '.') throw new UnsafePathError('Path traversal is not allowed.');
    if (/[<>:"|?*\u0000-\u001f]/.test(p)) throw new UnsafePathError(`Invalid character in "${p}".`);
    if (WINDOWS_RESERVED.has(p.split('.')[0].toUpperCase())) throw new UnsafePathError(`Reserved name "${p}".`);
    if (/[. ]$/.test(p)) throw new UnsafePathError(`Segment "${p}" may not end with a dot or space.`);
  }
  return parts.join('/');
}

export function joinRel(...segments: string[]): string {
  return assertSafeRelativePath(segments.filter(Boolean).join('/'));
}

export function dirnameRel(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
}

export function basenameRel(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i < 0 ? rel : rel.slice(i + 1);
}

export function extname(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

export function versionSuffix(version: number): string {
  return `v${pad(version, 3)}`;
}

/**
 * Pick the next free version number given existing file names in a folder.
 * Matches `<stem>_vNNN.<ext>` and returns max + 1 (never overwrites).
 */
export function nextVersion(existingNames: string[], stem: string): number {
  const re = new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_v(\\d{3,})\\.[a-z0-9]+$`, 'i');
  let max = 0;
  for (const n of existingNames) {
    const m = re.exec(n);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max + 1;
}

/** Root folder name suggestion: OJT_AutoGen_Lean_Tech_Labs_2026 */
export function suggestWorkspaceName(company: string, year: number | string): string {
  const words = (company || 'OJT').split(/\s+/).slice(0, 3).join(' ');
  return sanitizeSegment(`OJT_AutoGen_${words}_${year}`, 'OJT_AutoGen');
}

const ALLOWED_UPLOAD_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf',
  'txt', 'md', 'csv', 'json', 'xml', 'html', 'css', 'js', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'cs', 'php', 'sql', 'kt', 'go', 'rs', 'rb', 'swift', 'dart', 'yaml', 'yml',
  'zip', 'ics', 'mp4', 'mov', 'webm', 'mp3', 'm4a', 'wav',
]);
const BLOCKED_EXT = new Set(['exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'ps1', 'vbs', 'sh', 'app', 'dll', 'jar', 'lnk', 'reg']);

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export function validateUpload(name: string, size: number): { ok: true } | { ok: false; reason: string } {
  const ext = extname(name);
  if (BLOCKED_EXT.has(ext)) return { ok: false, reason: `Executable files (.${ext}) cannot be stored as evidence.` };
  if (!ALLOWED_UPLOAD_EXT.has(ext)) return { ok: false, reason: `Unsupported file type ".${ext || 'none'}".` };
  if (size <= 0) return { ok: false, reason: 'The file is empty.' };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, reason: 'The file is larger than 50 MB.' };
  return { ok: true };
}

export function mimeFromExt(ext: string): string {
  const map: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
      pdf: 'application/pdf', txt: 'text/plain', html: 'text/html', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    zip: 'application/zip', ics: 'text/calendar', mp4: 'video/mp4', mp3: 'audio/mpeg',
  };
  return map[ext.toLowerCase()] ?? 'application/octet-stream';
}

export function isImageExt(ext: string): boolean {
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext.toLowerCase());
}
