/**
 * Part A — pre-deployment clearance. Real official documents only; the app
 * never generates them. "Uploaded" is not "Verified": verification is a
 * separate, manual status set after the school/adviser actually accepts it.
 */
import { useState } from 'react';
import { ShieldCheck, Upload, FolderOpen } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { PART_A_STATUS_LABEL } from '@/services/parta/parta';
import type { PartAStatus } from '@/types/domain';
import { Card, Field, FileButton, Modal, Notice, PageHead, Pill, Progress, ReasonModal } from '@/components/ui';

const TONE: Record<PartAStatus, string> = { not_uploaded: '', uploaded: 'blue', submitted: 'purple', verified: 'green', needs_revision: 'red', not_applicable: 'amber' };

export function PartAPage() {
  const s = useServices();
  useApp((st) => st.rev);
  const reqs = s.partA.list();
  const st = s.partA.status();
  const override = s.repo.partAOverride();
  const [na, setNa] = useState<string | null>(null);
  const [naReason, setNaReason] = useState('');
  const [naOk, setNaOk] = useState(false);
  const [ovOpen, setOvOpen] = useState(false);

  return (
    <div>
      <PageHead eyebrow="Before deployment" title="Part A · Pre-deployment requirements" sub="Upload your actual official documents and record their status as your school processes them. Nothing here is generated.">
        <button className="btn" onClick={() => act(() => s.ws.open('01_Pre_Deployment_Documents'))}><FolderOpen size={14} /> Open folder</button>
      </PageHead>
      <div className="grid g21">
        <Card title="Requirements" right={<Pill tone={st.cleared ? 'green' : 'amber'}>{st.verified}/{st.total} verified</Pill>}>
          <Progress value={(st.verified / Math.max(1, st.total)) * 100} />
          <table className="data mt">
            <thead><tr><th>Requirement</th><th>Status</th><th>File</th><th /></tr></thead>
            <tbody>
              {reqs.map((r) => {
                const cur = r.documents.find((d) => d.is_current) ?? r.documents[0];
                return (
                  <tr key={r.id}>
                    <td><b>{r.name}</b>{r.na_reason && <div className="tiny">N/A: {r.na_reason}</div>}{r.verification_date && <div className="tiny">Verified {r.verification_date}{r.reviewer ? ` by ${r.reviewer}` : ''}</div>}</td>
                    <td>
                      <select
                        aria-label={`Status of ${r.name}`}
                        value={r.status}
                        onChange={(e) => {
                          const v = e.target.value as PartAStatus;
                          if (v === 'not_applicable') { setNa(r.id); setNaReason(''); setNaOk(false); return; }
                          void act(() => s.partA.setStatus(r.id, v), `Status set to ${PART_A_STATUS_LABEL[v]}.`);
                        }}
                      >
                        {(Object.keys(PART_A_STATUS_LABEL) as PartAStatus[]).map((k) => <option key={k} value={k} disabled={k !== 'not_applicable' && k !== 'not_uploaded' && !cur}>{PART_A_STATUS_LABEL[k]}</option>)}
                      </select>
                      <div style={{ marginTop: 4 }}><Pill tone={TONE[r.status]}>{PART_A_STATUS_LABEL[r.status]}</Pill></div>
                    </td>
                    <td>
                      {cur ? <button className="linkbtn" onClick={() => act(() => s.ws.open(cur.rel_path))}>{cur.original_name}</button> : <span className="tiny">—</span>}
                      {r.documents.length > 1 && <div className="tiny">{r.documents.length} revisions kept</div>}
                    </td>
                    <td><FileButton label="{cur ? 'Replace' : 'Upload'}" className="btn small" accept=".pdf,image/*,.docx" onFile={(n, b) => act(async () => { const res = await s.partA.upload(r.id, n, b); if (res.duplicate) useApp.getState().toast('Identical file already stored for this requirement.', 'info'); }, 'Document stored. Mark it Verified only after the school accepts it.')} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <div className="stack">
          <div className="bigcallout">
            <h3><ShieldCheck size={16} /> {st.cleared ? (st.viaOverride ? 'Cleared by school override' : 'Cleared for deployment') : 'Not yet cleared'}</h3>
            <p>{st.cleared ? 'Every requirement is verified or not applicable.' : `${st.pending.length} requirement(s) still need verification. Daily logging still works; the final audit will list what is missing.`}</p>
          </div>
          <Card title="School-specific override">
            <p className="small muted" style={{ marginTop: 0 }}>Use only if your school formally waives Part A verification for you. The reason is recorded in your audit history and the final audit.</p>
            {override.enabled ? (
              <>
                <Notice tone="amber">Override active: {override.reason}</Notice>
                <button className="btn small" onClick={() => act(() => s.partA.setOverride(false, ''), 'Override removed.')}>Remove override</button>
              </>
            ) : <button className="btn small" onClick={() => setOvOpen(true)}>Enable override…</button>}
          </Card>
          <Card title="Status meanings">
            <div className="tiny">
              <p><b>Uploaded</b> — the file is stored here. It does not mean the school accepted it.</p>
              <p><b>Submitted</b> — you handed it to your coordinator.</p>
              <p><b>Accepted/Verified</b> — the school confirmed it. Set only after that happens.</p>
              <p><b>Not Applicable</b> — requires a reason and confirmation.</p>
            </div>
          </Card>
        </div>
      </div>

      {na && (
        <Modal title="Mark as Not Applicable" onClose={() => setNa(null)} footer={<><button className="btn" onClick={() => setNa(null)}>Cancel</button><button className="btn primary" disabled={!naReason.trim() || !naOk} onClick={() => act(() => { s.partA.setStatus(na, 'not_applicable', { naReason, naConfirmed: true }); setNa(null); }, 'Marked as Not Applicable.')}>Confirm</button></>}>
          <Field label="Reason"><input value={naReason} onChange={(e) => setNaReason(e.target.value)} placeholder="e.g. Waived by the practicum coordinator for online placements" /></Field>
          <label className="small row"><input type="checkbox" checked={naOk} onChange={(e) => setNaOk(e.target.checked)} /> I confirm this requirement does not apply to me according to my school.</label>
        </Modal>
      )}
      {ovOpen && <ReasonModal title="Enable Part A override" label="School-specific reason" confirmLabel="Enable override" onCancel={() => setOvOpen(false)} onConfirm={(r) => act(() => { s.partA.setOverride(true, r); setOvOpen(false); }, 'Override enabled.')} />}
    </div>
  );
}
