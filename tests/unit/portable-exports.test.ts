import { describe, expect, it } from 'vitest';
import { renderHtml, renderText } from '../../src/services/documents/render/text';
import type { AcademicDocument } from '../../src/services/documents/model';
import { DEFAULT_DOCUMENT_FORMAT } from '@/services/db/repo';

describe('portable document exports', () => {
  const doc = {
    headerLines: ['Training journal'], meta: { title: 'Work <notes>' }, format: DEFAULT_DOCUMENT_FORMAT,
    blocks: [
      { t: 'field', label: 'Activities', paragraphs: ['Built a form & checked it.'] },
      { t: 'table', header: true, columns: [{ header: 'Date' }], rows: [['2026-12-13']] },
      { t: 'figure', number: 1, bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', caption: '<script>unsafe</script>' },
    ],
  } as AcademicDocument;
  it('retains text, table headers, dates and figure captions', () => {
    const text = renderText(doc);
    expect(text).toContain('Activities\nBuilt a form & checked it.');
    expect(text).toContain('Date\n2026-12-13');
    expect(text).toContain('Figure 1.');
  });
  it('escapes user content and embeds photo data in standalone HTML', () => {
    const html = renderHtml(doc);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('data:image/png;base64,AQID');
    expect(html).toContain('Work &lt;notes&gt;');
  });
});
