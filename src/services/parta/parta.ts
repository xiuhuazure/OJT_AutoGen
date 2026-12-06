/**
 * Part A — manual pre-deployment clearance gate. The app stores and tracks the
 * student's real official documents; it never generates or impersonates them.
 * "Uploaded" is never treated as "Verified". Replacing a document keeps every
 * previous original as a revision.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { validateUpload } from '@/services/filesystem/paths';
import type { PartARequirement, PartAStatus } from '@/types/domain';

export const PART_A_STATUS_LABEL: Record<PartAStatus, string> = {
  not_uploaded: 'Not Uploaded',
  uploaded: 'Uploaded',
  submitted: 'Submitted',
  verified: 'Accepted/Verified',
  needs_revision: 'Rejected/Needs Revision',
  not_applicable: 'Not Applicable',
};

export interface ClearanceStatus {
  cleared: boolean;
  viaOverride: boolean;
  verified: number;
  total: number;
  pending: Array<{ name: string; status: PartAStatus }>;
}

export class PartAService {
  constructor(private repo: Repo, private ws: WorkspaceService) {}

  list(): Array<PartARequirement & { documents: ReturnType<Repo['partADocuments']> }> {
    return this.repo.partARequirements().map((r) => ({ ...r, documents: this.repo.partADocuments(r.id) }));
  }

  async upload(requirementId: string, name: string, bytes: Uint8Array): Promise<{ duplicate: boolean }> {
    const req = this.repo.partARequirements().find((r) => r.id === requirementId);
    if (!req) throw new Error('Unknown requirement.');
    const v = validateUpload(name, bytes.byteLength);
    if (!v.ok) throw new Error(v.reason);
    const { file, duplicateOf } = await this.ws.storeOriginal(`01_Pre_Deployment_Documents/${req.folder}`, name, bytes);
    const rev = (this.repo.db.scalar<number>('SELECT MAX(revision) FROM part_a_documents WHERE requirement_id = ?', [requirementId]) ?? 0) + 1;
    this.repo.db.tx(() => {
      this.repo.db.run('UPDATE part_a_documents SET is_current = 0 WHERE requirement_id = ?', [requirementId]);
      this.repo.db.run('INSERT INTO part_a_documents (id, requirement_id, file_id, revision, is_current, uploaded_at) VALUES (?,?,?,?,1,?)', [uuid(), requirementId, file.id, rev, nowIso()]);
      // a new upload resets verification: it must be checked again
      this.repo.db.run(`UPDATE part_a_requirements SET status='uploaded', verification_date=NULL, updated_at=? WHERE id=?`, [nowIso(), requirementId]);
      this.repo.audit('part_a_upload', 'part_a_requirement', requirementId, { revision: rev, file: file.rel_path });
    });
    return { duplicate: !!duplicateOf };
  }

  setStatus(requirementId: string, status: PartAStatus, extra: { notes?: string; reviewer?: string; verificationDate?: string | null; naReason?: string; naConfirmed?: boolean } = {}): void {
    const req = this.repo.partARequirements().find((r) => r.id === requirementId);
    if (!req) throw new Error('Unknown requirement.');
    const hasDoc = this.repo.partADocuments(requirementId).length > 0;
    if (['uploaded', 'submitted', 'verified', 'needs_revision'].includes(status) && !hasDoc) throw new Error('Upload the document before changing its status.');
    if (status === 'not_applicable' && (!extra.naReason?.trim() || !extra.naConfirmed)) throw new Error('"Not Applicable" needs a reason and explicit confirmation.');
    this.repo.db.run(
      `UPDATE part_a_requirements SET status=?, notes=COALESCE(?, notes), reviewer=COALESCE(?, reviewer), verification_date=?, na_reason=?, updated_at=? WHERE id=?`,
      [status, extra.notes ?? null, extra.reviewer ?? null, status === 'verified' ? extra.verificationDate ?? nowIso().slice(0, 10) : null, status === 'not_applicable' ? extra.naReason!.trim() : '', nowIso(), requirementId],
    );
    this.repo.audit('part_a_status', 'part_a_requirement', requirementId, { status });
  }

  setOverride(enabled: boolean, reason: string): void {
    if (enabled && !reason.trim()) throw new Error('An override needs the school-specific reason.');
    this.repo.setSetting('part_a_override', { enabled, reason: reason.trim(), at: enabled ? nowIso() : null });
    this.repo.audit(enabled ? 'part_a_override_enabled' : 'part_a_override_disabled', 'part_a', '', { reason });
  }

  status(): ClearanceStatus {
    const reqs = this.repo.partARequirements();
    const done = reqs.filter((r) => r.status === 'verified' || r.status === 'not_applicable');
    const override = this.repo.partAOverride();
    return {
      cleared: done.length === reqs.length || override.enabled,
      viaOverride: done.length !== reqs.length && override.enabled,
      verified: done.length,
      total: reqs.length,
      pending: reqs.filter((r) => !done.includes(r)).map((r) => ({ name: r.name, status: r.status })),
    };
  }
}
