/**
 * Company Evaluation and Certificate of Completion (V4 §6.4). The student
 * uploads the ACTUAL documents; the app only tracks status. Nothing here is
 * ever generated or filled in on the company's behalf.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { validateUpload } from '@/services/filesystem/paths';

export type CompletionKind = 'company_evaluation' | 'certificate_of_completion';
export type CompletionStatus = 'not_requested' | 'requested' | 'received' | 'complete_signed';

export interface CompletionDoc {
  id: string;
  doc_kind: CompletionKind;
  status: CompletionStatus;
  requested_at: string | null;
  received_date: string | null;
  supervisor_name: string;
  company_name: string;
  is_signed: boolean;
  file_id: string | null;
  notes: string;
  rel_path?: string | null;
  original_name?: string | null;
}

export const COMPLETION_LABEL: Record<CompletionKind, string> = {
  company_evaluation: 'Company Evaluation (Supervisor’s Evaluation Form)',
  certificate_of_completion: 'Certificate of Completion',
};

export const COMPLETION_STATUS_LABEL: Record<CompletionStatus, string> = {
  not_requested: 'Not requested',
  requested: 'Requested',
  received: 'Received',
  complete_signed: 'Complete and signed',
};

const FOLDER: Record<CompletionKind, string> = {
  company_evaluation: '10_Company_Evaluation_and_Completion/Company_Evaluation',
  certificate_of_completion: '10_Company_Evaluation_and_Completion/Certificate_of_Completion',
};

export class CompletionService {
  constructor(private repo: Repo, private ws: WorkspaceService) {}

  private ensure(kind: CompletionKind): void {
    const pl = this.repo.placement();
    this.repo.db.run(
      `INSERT OR IGNORE INTO company_evaluations (id, doc_kind, status, supervisor_name, company_name, updated_at) VALUES (?,?,?,?,?,?)`,
      [uuid(), kind, 'not_requested', pl?.supervisor_name ?? '', pl?.company_name ?? '', nowIso()],
    );
  }

  list(): CompletionDoc[] {
    (['company_evaluation', 'certificate_of_completion'] as const).forEach((k) => this.ensure(k));
    return this.repo.db
      .all<any>(`SELECT c.*, f.rel_path, f.original_name FROM company_evaluations c LEFT JOIN stored_files f ON f.id = c.file_id ORDER BY c.doc_kind`)
      .map((r) => ({ ...r, is_signed: !!r.is_signed }));
  }

  get(kind: CompletionKind): CompletionDoc {
    return this.list().find((d) => d.doc_kind === kind)!;
  }

  markRequested(kind: CompletionKind, date = nowIso().slice(0, 10)): void {
    this.ensure(kind);
    this.repo.db.run(`UPDATE company_evaluations SET status = CASE WHEN status = 'not_requested' THEN 'requested' ELSE status END, requested_at = ?, updated_at = ? WHERE doc_kind = ?`, [date, nowIso(), kind]);
    this.repo.audit('completion_requested', 'company_evaluation', kind);
  }

  async upload(kind: CompletionKind, name: string, bytes: Uint8Array, details: { receivedDate: string; supervisorName?: string; companyName?: string; notes?: string }): Promise<void> {
    const v = validateUpload(name, bytes.byteLength);
    if (!v.ok) throw new Error(v.reason);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(details.receivedDate)) throw new Error('Enter the date you received the document.');
    this.ensure(kind);
    const { file } = await this.ws.storeOriginal(FOLDER[kind], name, bytes);
    this.repo.db.run(
      `UPDATE company_evaluations SET status='received', file_id=?, received_date=?, supervisor_name=COALESCE(?, supervisor_name), company_name=COALESCE(?, company_name), notes=COALESCE(?, notes), is_signed=0, updated_at=? WHERE doc_kind=?`,
      [file.id, details.receivedDate, details.supervisorName ?? null, details.companyName ?? null, details.notes ?? null, nowIso(), kind],
    );
    this.repo.audit('completion_uploaded', 'company_evaluation', kind, { file: file.rel_path });
  }

  /** The student confirms the uploaded document is complete and signed. */
  confirmSigned(kind: CompletionKind, signed: boolean): void {
    const d = this.get(kind);
    if (signed && !d.file_id) throw new Error('Upload the actual signed document first.');
    this.repo.db.run(`UPDATE company_evaluations SET is_signed=?, status=?, updated_at=? WHERE doc_kind=?`, [signed ? 1 : 0, signed ? 'complete_signed' : d.file_id ? 'received' : d.status, nowIso(), kind]);
    this.repo.audit('completion_signed', 'company_evaluation', kind, { signed });
  }
}
