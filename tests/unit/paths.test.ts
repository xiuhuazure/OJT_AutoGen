import { describe, expect, it } from 'vitest';
import { assertSafeRelativePath, nextVersion, sanitizeFilename, sanitizeSegment, suggestWorkspaceName, validateUpload } from '@/services/filesystem/paths';
import { safeJoin } from '../../devbridge/nodeFs';

describe('filename sanitization', () => {
  it('removes characters invalid on Windows/macOS/Linux', () => {
    expect(sanitizeSegment('Week 1: Journal <draft>?*|"')).toBe('Week_1_Journal_draft');
    expect(sanitizeSegment('../../etc/passwd')).toBe('etc_passwd');
    expect(sanitizeSegment('CON')).toBe('_CON');
    expect(sanitizeSegment('Piñas Résumé')).toBe('Pinas_Resume');
    expect(sanitizeSegment('   ')).toBe('untitled');
    expect(sanitizeSegment('a'.repeat(200)).length).toBeLessThanOrEqual(80);
  });
  it('preserves a sanitized extension', () => {
    expect(sanitizeFilename('My Screenshot (1).PNG')).toBe('My_Screenshot_(1).png');
    expect(sanitizeFilename('evil.exe\u0000.png')).toMatch(/\.png$/);
  });
  it('suggests a workspace name', () => {
    expect(suggestWorkspaceName('Lean Tech Labs Software Development Services', 2026)).toBe('OJT_AutoGen_Lean_Tech_Labs_2026');
  });
});

describe('path traversal prevention', () => {
  const bad = ['../x', 'a/../../b', '/etc/passwd', 'C:/Windows', 'C:\\Windows', '\\\\server\\share', 'a/\u0000b', 'NUL/x', 'a/b.', './a'];
  for (const p of bad) {
    it(`rejects ${JSON.stringify(p)}`, () => {
      expect(() => assertSafeRelativePath(p)).toThrow();
    });
  }
  it('accepts normal relative paths', () => {
    expect(assertSafeRelativePath('04_Weekly_Training_Journals/Week_01/file_v001.docx')).toBe('04_Weekly_Training_Journals/Week_01/file_v001.docx');
    expect(assertSafeRelativePath('a\\b\\c.txt')).toBe('a/b/c.txt');
  });
  it('the Node/Rust-equivalent safeJoin also refuses escapes', () => {
    expect(() => safeJoin('/tmp/ws', '../outside')).toThrow();
    expect(() => safeJoin('/tmp/ws', '/abs')).toThrow();
    expect(safeJoin('/tmp/ws', 'a/b')).toBe('/tmp/ws/a/b');
  });
});

describe('document version numbering', () => {
  it('never reuses an existing version', () => {
    const stem = 'Week_01_Weekly_Training_Journal_2026-12-14_to_2026-12-18';
    expect(nextVersion([], stem)).toBe(1);
    expect(nextVersion([`${stem}_v001.docx`, `${stem}_v001.pdf`, `${stem}_v002.docx`, 'other_v009.docx'], stem)).toBe(3);
  });
});

describe('upload validation', () => {
  it('blocks executables and oversized files', () => {
    expect(validateUpload('x.exe', 10).ok).toBe(false);
    expect(validateUpload('x.png', 60 * 1024 * 1024).ok).toBe(false);
    expect(validateUpload('x.png', 0).ok).toBe(false);
    expect(validateUpload('shot.PNG', 1000).ok).toBe(true);
  });
});
