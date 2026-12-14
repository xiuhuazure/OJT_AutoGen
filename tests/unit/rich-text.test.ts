import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { richRuns, richHtml, plainRichText } from '@/services/documents/richText';
import { renderDocx } from '@/services/documents/render/docx';
import { buildPdfDefinition } from '@/services/documents/render/pdf';
import { DEFAULT_DOCUMENT_FORMAT } from '@/services/db/repo';
import type { AcademicDocument } from '@/services/documents/model';

it('preserves selected bold, italic and font sizes without allowing HTML injection', async () => {
  const content = richRuns('I **checked** the __layout__ at [size=18]the end[/size].');
  expect(content.find((r) => r.text === 'checked')?.bold).toBe(true);
  expect(content.find((r) => r.text === 'layout')?.italic).toBe(true);
  expect(content.find((r) => r.text === 'the end')?.size).toBe(18);
  expect(plainRichText('**I checked** the __layout__.')).toBe('I checked the layout.');
  expect(richHtml('<script>alert(1)</script>')).not.toContain('<script>');
  const doc: AcademicDocument = { headerLines: ['PHINMA UPang College Urdaneta', 'CITE'], footerTitle: 'Journal', format: DEFAULT_DOCUMENT_FORMAT, meta: { title: 'Journal' }, blocks: [{ t: 'para', content }] };
  const zip = await JSZip.loadAsync(await renderDocx(doc));
  const xml = await zip.file('word/document.xml')!.async('string');
  expect(xml).toContain('Tahoma');
  expect(xml).toContain('w:sz w:val="36"');
  expect(xml).toContain('<w:b');
  const definition = buildPdfDefinition(doc) as any;
  expect(definition.content[0].text.find((r: any) => r.text === 'the end').fontSize).toBe(18);
});
