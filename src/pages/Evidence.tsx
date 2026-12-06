/**
 * Evidence manager: task evidence (screenshots, files linked to daily
 * activities) and workplace evidence (narrated events with photos, on the
 * configured cadence), plus the periodic Workplace Evidence Report.
 */
import { useEffect, useState } from 'react';
import { Upload, Plus, Download, Image as ImageIcon, FileText } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { navigate, setQuery, useRoute } from '@/state/router';
import { appNow } from '@/services/app/context';
import { REDACTION_REMINDER, WORKPLACE_CATEGORIES } from '@/services/evidence/evidence';
import { endOfMonth, formatLong, formatMonthYear, startOfMonth, type ISODate } from '@/services/time/dates';
import type { EvidenceItem, WorkplaceEvent } from '@/types/domain';
import { Card, Field, FileButton, Modal, Notice, PageHead, Pill, Tabs } from '@/components/ui';

type Tab = 'task' | 'workplace' | 'report';

export function Thumb({ item, size = 120 }: { item: Pick<EvidenceItem, 'rel_path' | 'mime' | 'original_name'>; size?: number }) {
  const s = useServices();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    if (item.rel_path && /^image\//.test(item.mime ?? '')) {
      void s.ws.readFile(item.rel_path).then((b) => { u = URL.createObjectURL(new Blob([b as BlobPart], { type: item.mime })); setUrl(u); }).catch(() => setUrl(null));
    }
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [item.rel_path, item.mime, s.ws]);
  return (
    <div className="thumb" style={{ height: size }}>
      {url ? <img src={url} alt={item.original_name} /> : <div className="thumbicon">{/^image\//.test(item.mime ?? '') ? <ImageIcon size={22} /> : <FileText size={22} />}<span className="tiny">{item.original_name}</span></div>}
    </div>
  );
}

export function EvidencePage() {
  const s = useServices();
  useApp((st) => st.rev);
  const route = useRoute();
  const tab = (route.query.tab as Tab) || 'task';
  const today = appNow(s.repo).date;
  const due = s.evidence.workplaceDue(today);
  return (
    <div>
      <PageHead eyebrow="Evidence" title="Evidence Manager" sub="Screenshots and files that support your daily work, and narrated workplace participation records.">
        <button className="btn" onClick={() => act(() => s.evidence.exportEvidenceIndex(), 'Evidence index exported.')}><Download size={14} /> Evidence index</button>
      </PageHead>
      <Notice>{REDACTION_REMINDER}</Notice>
      {due.due && <Notice tone="amber">Workplace evidence is due: {due.label}. <button className="linkbtn" onClick={() => setQuery({ tab: 'workplace' })}>Add an event →</button></Notice>}
      <Tabs<Tab> tabs={[['task', 'Task evidence'], ['workplace', 'Workplace events'], ['report', 'Workplace report']]} value={tab} onChange={(t) => setQuery({ tab: t })} />
      <div className="mt">{tab === 'task' ? <TaskEvidence /> : tab === 'workplace' ? <Workplace /> : <PeriodReport />}</div>
    </div>
  );
}

// ------------------------------------------------------------------ task evidence
function TaskEvidence() {
  const s = useServices();
  const items = s.repo.evidence({ scope: 'task' });
  const [edit, setEdit] = useState<EvidenceItem | null>(null);
  const today = appNow(s.repo).date;
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <FileButton label="Add evidence for today" className="btn primary" accept="image/*,.pdf,.docx,.xlsx,.pptx,.txt" onFile={(n, b) => act(async () => { const r = await s.evidence.add(n, b, { scope: 'task', related_date: today, title: n.replace(/\.[^.]+$/, '') }); setEdit(r.item); }, 'Stored in your workspace.')} />
        <span className="tiny">To link evidence to a specific activity, add it from that day's journal.</span>
      </div>
      {!items.length ? <div className="empty">No task evidence yet.</div> : (
        <div className="evidencegrid">
          {items.map((e) => (
            <button key={e.id} className="evidencecard" onClick={() => setEdit(e)}>
              <Thumb item={e} />
              <div className="small"><b>{e.title || e.original_name}</b></div>
              <div className="tiny">{e.related_date ? formatLong(e.related_date) : 'No date'}{e.week_number ? ` · Week ${e.week_number}` : ''}</div>
              <div className="row" style={{ gap: 4, marginTop: 4 }}>
                {e.include_in_journal && <Pill tone="green">In journal</Pill>}
                {e.portfolio_approved && <Pill tone="purple">Portfolio</Pill>}
                {e.confidentiality === 'confidential' && <Pill tone="red">Confidential</Pill>}
              </div>
            </button>
          ))}
        </div>
      )}
      {edit && <EvidenceModal item={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function EvidenceModal({ item, onClose }: { item: EvidenceItem; onClose: () => void }) {
  const s = useServices();
  const [v, setV] = useState(item);
  const flags = s.evidence.narrationCheck(item.id);
  const save = () => act(() => { s.evidence.update(item.id, { title: v.title, caption: v.caption, narration: v.narration, narration_confirmed: v.narration_confirmed, related_date: v.related_date, confidentiality: v.confidentiality, people_permission: v.people_permission, include_in_journal: v.include_in_journal, portfolio_approved: v.portfolio_approved }); onClose(); }, 'Evidence updated.');
  return (
    <Modal title="Evidence details" onClose={onClose} wide footer={<><button className="btn danger" onClick={() => act(() => { s.repo.archiveEvidence(item.id); onClose(); }, 'Evidence archived (the file stays in your workspace).')}>Archive</button><button className="btn" onClick={() => act(() => s.ws.open(item.rel_path!))}>Open file</button><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="grid g2">
        <div><Thumb item={item} size={220} /><div className="tiny mt path">{item.rel_path}</div></div>
        <div>
          <Field label="Title"><input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="Related date"><input type="date" value={v.related_date ?? ''} onChange={(e) => setV({ ...v, related_date: e.target.value || null })} /></Field>
          <Field label="Figure caption (factual)" hint="e.g. Responsive navigation bar after the mobile fix"><input value={v.caption} onChange={(e) => setV({ ...v, caption: e.target.value })} /></Field>
          <Field label="Confidentiality">
            <select value={v.confidentiality} onChange={(e) => setV({ ...v, confidentiality: e.target.value as EvidenceItem['confidentiality'] })}><option value="public">Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option></select>
          </Field>
          <Field label="People shown">
            <select value={v.people_permission} onChange={(e) => setV({ ...v, people_permission: e.target.value as EvidenceItem['people_permission'] })}><option value="none_shown">No people shown</option><option value="permission_granted">Permission granted</option><option value="not_confirmed">Not confirmed</option></select>
          </Field>
        </div>
      </div>
      <Field label="Narration (optional — what this shows, in your words)"><textarea rows={3} value={v.narration} onChange={(e) => setV({ ...v, narration: e.target.value, narration_confirmed: false })} /></Field>
      {flags.length > 0 && <Notice tone="amber">These terms are not in your records for that day: {flags.join(', ')}. Make sure the narration is accurate.</Notice>}
      {v.narration && <label className="small row"><input type="checkbox" checked={v.narration_confirmed} onChange={(e) => setV({ ...v, narration_confirmed: e.target.checked })} /> I confirm this narration is accurate</label>}
      <label className="small row"><input type="checkbox" checked={v.include_in_journal} onChange={(e) => setV({ ...v, include_in_journal: e.target.checked })} /> Include as a figure in the weekly journal (images with a caption)</label>
      <label className="small row"><input type="checkbox" checked={v.portfolio_approved} onChange={(e) => setV({ ...v, portfolio_approved: e.target.checked })} /> Approved for the practicum portfolio</label>
    </Modal>
  );
}

// ------------------------------------------------------------------ workplace
const ROLE_LABEL: Record<WorkplaceEvent['student_role'], string> = { participated: 'Participated', assisted: 'Assisted', observed: 'Observed', attended: 'Attended', other: 'Other' };

function Workplace() {
  const s = useServices();
  const events = s.repo.workplaceEvents();
  const [edit, setEdit] = useState<Partial<WorkplaceEvent> | null>(null);
  const today = appNow(s.repo).date;
  const cad = s.repo.evidenceCadence();
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="btn primary" onClick={() => setEdit({ title: '', event_date: today, category: WORKPLACE_CATEGORIES[1], cadence: cad.cadence })}><Plus size={14} /> New workplace event</button>
        <span className="tiny">Cadence: {cad.cadence === 'custom' ? `every ${cad.customEveryDays} days` : cad.cadence} · <button className="linkbtn" onClick={() => navigate('/settings?tab=evidence')}>change</button></span>
      </div>
      {!events.length && <div className="empty">No workplace events yet. Record office visits, team activities, trainings, or orientations you took part in — with a narrative of what happened.</div>}
      <div className="stack">
        {events.map((e) => {
          const imgs = s.repo.workplaceImages(e.id);
          return (
            <Card key={e.id} title={e.title} right={<><Pill tone={e.review_status === 'confirmed' ? 'green' : 'amber'}>{e.review_status === 'confirmed' ? 'Confirmed' : 'Draft'}</Pill><button className="btn small" onClick={() => setEdit(e)}>Edit</button></>}>
              <div className="tiny">{formatLong(e.event_date)} · {e.category} · {ROLE_LABEL[e.student_role]}{e.department ? ` · ${e.department}` : ''}</div>
              <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{e.narrative || <span className="muted">No narrative yet — an event needs one before it is confirmed.</span>}</p>
              <div className="evidencegrid">
                {imgs.map((im) => (
                  <div key={im.id} className="evidencecard">
                    <Thumb item={im.evidence} size={100} />
                    <input className="input" value={im.caption} placeholder="Caption" onChange={(ev) => s.evidence.updateEventImage(im.id, { caption: ev.target.value })} onBlur={() => useApp.getState().bump()} />
                    <label className="tiny row"><input type="checkbox" checked={im.include_in_report} onChange={(ev) => act(() => s.evidence.updateEventImage(im.id, { include_in_report: ev.target.checked }))} /> In report</label>
                  </div>
                ))}
              </div>
              <div className="row mt">
                <FileButton label="Add photo" className="btn small" accept="image/*" onFile={(n, b) => act(() => s.evidence.addEventImage(e.id, n, b, ''), 'Photo added. Add a caption.')} />
                {e.review_status !== 'confirmed' && <button className="btn small primary" onClick={() => act(() => s.evidence.confirmEvent(e.id), 'Event confirmed.')}>Confirm event</button>}
              </div>
            </Card>
          );
        })}
      </div>
      {edit && <EventModal init={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function EventModal({ init, onClose }: { init: Partial<WorkplaceEvent>; onClose: () => void }) {
  const s = useServices();
  const [v, setV] = useState<Partial<WorkplaceEvent>>({ department: '', context: '', narrative: '', student_role: 'participated', observations: '', outcome: '', people_note: '', confidentiality: 'internal', ...init });
  const set = (p: Partial<WorkplaceEvent>) => setV({ ...v, ...p });
  return (
    <Modal
      title={init.id ? 'Edit workplace event' : 'New workplace event'}
      onClose={onClose}
      wide
      footer={<>{init.id && <button className="btn danger" onClick={() => act(() => { s.evidence.archiveEvent(init.id!); onClose(); }, 'Event archived.')}>Archive</button>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!v.title?.trim() || !v.event_date} onClick={() => act(() => { s.evidence.saveEvent({ ...v, review_status: init.review_status === 'confirmed' ? 'draft' : v.review_status } as WorkplaceEvent); onClose(); }, 'Event saved.')}>Save</button></>}
    >
      <div className="formgrid">
        <Field label="Title" className="full"><input value={v.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Monthly team planning meeting" /></Field>
        <Field label="Date"><input type="date" value={v.event_date ?? ''} onChange={(e) => set({ event_date: e.target.value })} /></Field>
        <Field label="Category"><select value={v.category} onChange={(e) => set({ category: e.target.value })}>{WORKPLACE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Your role"><select value={v.student_role} onChange={(e) => set({ student_role: e.target.value as WorkplaceEvent['student_role'] })}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Department / team (optional)"><input value={v.department} onChange={(e) => set({ department: e.target.value })} /></Field>
        <Field label="What happened (narrative)" className="full" hint="Describe what actually took place and what you did. Photos alone are not a report."><textarea rows={5} value={v.narrative} onChange={(e) => set({ narrative: e.target.value })} /></Field>
        <Field label="Context (optional)" className="full"><input value={v.context} onChange={(e) => set({ context: e.target.value })} /></Field>
        <Field label="Observations / learning (optional)"><textarea rows={2} value={v.observations} onChange={(e) => set({ observations: e.target.value })} /></Field>
        <Field label="Outcome (optional)"><textarea rows={2} value={v.outcome} onChange={(e) => set({ outcome: e.target.value })} /></Field>
        <Field label="People shown in photos"><input value={v.people_note} onChange={(e) => set({ people_note: e.target.value })} placeholder="e.g. Team members, permission given verbally" /></Field>
        <Field label="Confidentiality"><select value={v.confidentiality} onChange={(e) => set({ confidentiality: e.target.value as WorkplaceEvent['confidentiality'] })}><option value="public">Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option></select></Field>
      </div>
      {init.review_status === 'confirmed' && <Notice tone="amber">Saving changes returns this event to draft; confirm it again afterwards.</Notice>}
    </Modal>
  );
}

// ------------------------------------------------------------------ report
function PeriodReport() {
  const s = useServices();
  const today = appNow(s.repo).date;
  const [start, setStart] = useState<ISODate>(startOfMonth(today));
  const [end, setEnd] = useState<ISODate>(endOfMonth(today));
  const events = s.repo.workplaceEvents(start, end);
  const confirmed = events.filter((e) => e.review_status === 'confirmed');
  return (
    <Card title="Workplace Participation and Evidence Report">
      <div className="formgrid">
        <Field label="From"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
      </div>
      <p className="small">{confirmed.length} confirmed event(s) in this period{events.length > confirmed.length ? `; ${events.length - confirmed.length} draft event(s) will be left out` : ''}.</p>
      <button className="btn primary" disabled={!confirmed.length} onClick={() => act(() => s.evidence.exportWorkplaceReport(start, end, start.slice(0, 7) === end.slice(0, 7) ? formatMonthYear(start) : `${formatLong(start)} – ${formatLong(end)}`), 'Workplace evidence report exported (DOCX and PDF).')}><Download size={14} /> Export report</button>
    </Card>
  );
}
