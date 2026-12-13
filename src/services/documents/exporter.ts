/**
 * Versioned export pipeline: renders a document model to DOCX and PDF (plus
 * optional extra formats such as XLSX/PPTX), saves every file atomically as
 * `<stem>_vNNN.<ext>` in the correct workspace folder, verifies it, and
 * records a document_versions row with the source fingerprint for traceability.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import type { AcademicDocument } from './model';
import { renderDocx } from './render/docx';
import { renderPdf } from './render/pdf';
import { renderText, renderHtml } from './render/text';
import { TEMPLATE_VERSION } from './builders/weekly';
import type { DocumentVersion } from '@/types/domain';

export interface ExportRequest {
  docType: string;
  scopeKey: string;
  folder: string;
  stem: string;
  doc?: AcademicDocument;
  formats?: Array<'docx' | 'pdf'>;
  extra?: Array<{ ext: string; bytes: Uint8Array }>;
  sourceIds?: Record<string, string[]>;
  fingerprint?: string;
}

export interface ExportResult {
  version: number;
  files: Array<{ format: string; relPath: string; size: number; documentVersionId: string }>;
}

export class DocumentExporter {
  constructor(private repo: Repo, private ws: WorkspaceService) {}

  async export(req: ExportRequest): Promise<ExportResult> {
    const outputs: Array<{ ext: string; bytes: Uint8Array }> = [];
    const formats = req.formats ?? ['docx', 'pdf'];
    if (req.doc) {
      if (formats.includes('docx')) outputs.push({ ext: 'docx', bytes: await renderDocx(req.doc) });
      if (formats.includes('pdf')) outputs.push({ ext: 'pdf', bytes: await renderPdf(req.doc) });
      outputs.push({ ext: 'txt', bytes: new TextEncoder().encode(renderText(req.doc)) });
      outputs.push({ ext: 'html', bytes: new TextEncoder().encode(renderHtml(req.doc)) });
    }
    outputs.push(...(req.extra ?? []));
    if (!outputs.length) throw new Error('Nothing to export.');
    const version = await this.ws.nextVersionFor(req.folder, req.stem);
    const files: ExportResult['files'] = [];
    for (const o of outputs) {
      const rel = `${req.folder}/${this.ws.versionedName(req.stem, version, o.ext)}`;
      const f = await this.ws.writeFile(rel, o.bytes, 'generated');
      const id = uuid();
      this.repo.db.run(
        `INSERT INTO document_versions (id, doc_type, scope_key, version, format, file_id, template_version, source_ids, source_fingerprint, status, generated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [id, req.docType, req.scopeKey, version, o.ext, f.id, TEMPLATE_VERSION, JSON.stringify(req.sourceIds ?? {}), req.fingerprint ?? '', 'draft', nowIso()],
      );
      files.push({ format: o.ext, relPath: rel, size: f.size, documentVersionId: id });
    }
    this.repo.audit('document_exported', req.docType, req.scopeKey, { version, files: files.map((x) => x.relPath) });
    await this.ws.writeManifest().catch(() => undefined);
    return { version, files };
  }

  /** Latest exported version per format with a stale flag (source records changed since export). */
  latest(docType: string, scopeKey: string, currentFingerprint?: string): Array<DocumentVersion & { stale: boolean }> {
    const all = this.repo.documentVersions({ docType, scopeKey });
    const maxV = Math.max(0, ...all.map((d) => d.version));
    return all
      .filter((d) => d.version === maxV)
      .map((d) => ({ ...d, stale: !!currentFingerprint && !!d.source_fingerprint && d.source_fingerprint !== currentFingerprint }));
  }
}
