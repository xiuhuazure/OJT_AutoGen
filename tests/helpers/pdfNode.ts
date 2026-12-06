import type { PdfEngine } from '@/services/documents/render/pdf';

/** pdfmake's Node build with the standard PDF fonts (no font files needed). */
export async function nodePdfEngine(): Promise<PdfEngine> {
  const mod: any = await import('pdfmake');
  const pdfmake = mod.default ?? mod;
  pdfmake.setLocalAccessPolicy((p: string) => /^(Times|Helvetica|Courier)/.test(p));
  pdfmake.fonts = {
    Times: { normal: 'Times-Roman', bold: 'Times-Bold', italics: 'Times-Italic', bolditalics: 'Times-BoldItalic' },
    Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' },
  };
  return async (dd) => new Uint8Array(await pdfmake.createPdf(dd).getBuffer());
}
