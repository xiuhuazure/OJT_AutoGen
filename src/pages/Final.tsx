/**
 * Final Compilation: audit dashboard, Narrative Report section editor,
 * portfolio selection with privacy review, completion documents (company
 * evaluation, certificate), and the submission package.
 */
import { useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, MinusCircle, Download, Eye, Wand2, Upload, Package } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { navigate, setQuery, useRoute } from '@/state/router';
import { CHAPTER_TITLES, SECTIONS } from '@/services/final/narrative';
import { COMPLETION_LABEL, COMPLETION_STATUS_LABEL, type CompletionKind } from '@/services/final/completion';
import type { AuditItem } from '@/services/final/audit';
import { renderPdf } from '@/services/documents/render/pdf';
import { formatLong } from '@/services/time/dates';
import { Card, Field, FileButton, Modal, Notice, PageHead, PdfPreview, Pill, Progress, ReasonModal, Tabs } from '@/components/ui';
import { Thumb } from './Evidence';

type Tab = 'audit' | 'narrative' | 'portfolio' | 'completion' | 'package';

const STATE_ICON = { ok: <CheckCircle2 size={16} color="var(--green)" />, warning: <AlertTriangle size={16} color="#b7791f" />, missing: <XCircle size={16} color="var(--red)" />, na: <MinusCircle size={16} color="var(--muted)" /> };

export function FinalPage() {
  const s = useServices();
  useApp((st) => st.rev);
  const route = useRoute();
  const tab = (route.query.tab as Tab) || 'audit';
  const audit = s.final.run();
  const ok = audit.items.filter((i) => i.state === 'ok' || i.state === 'na').length;
  return (
    <div>
      <PageHead eyebrow="After deployment" title="Final Compilation" sub="Assemble the Narrative Report, portfolio, and completion documents from your confirmed records, then build your submission package.">
        <Pill tone={audit.ready ? 'green' : 'amber'}>{audit.ready ? 'Ready to submit' : `${audit.missing} missing · ${audit.warnings} to review`}</Pill>
      </PageHead>
      <Card><div className="spread small"><span>Final requirements</span><b>{ok}/{audit.items.length}</b></div><Progress value={(ok / Math.max(1, audit.items.length)) * 100} /></Card>
      <div className="mt"><Tabs<Tab> tabs={[['audit', 'Final audit'], ['narrative', 'Narrative Report'], ['portfolio', 'Portfolio'], ['completion', 'Evaluation & certificate'], ['package', 'Submission package']]} value={tab} onChange={(t) => setQuery({ tab: t })} /></div>
      <div className="mt">
        {tab === 'audit' ? <Audit items={audit.items} /> : tab === 'narrative' ? <Narrative /> : tab === 'portfolio' ? <Portfolio /> : tab === 'completion' ? <Completion /> : <PackageTab ready={audit.ready} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ audit
function Audit({ items }: { items: AuditItem[] }) {
  const s = useServices();
  const [na, setNa] = useState<AuditItem | null>(null);
  return (
    <Card title="Final audit" right={<span className="tiny">Every item says what is missing and where to fix it</span>}>
      {items.map((i) => (
        <div key={i.key} className="checkrow">
          {STATE_ICON[i.state]}
          <div className="checktext">
            <div className="checktitle">{i.label}</div>
            <div className="checkdesc">{i.state === 'na' ? `Not applicable: ${i.naReason}` : i.detail}</div>
          </div>
          {i.state !== 'ok' && i.state !== 'na' && i.fix && <button className="btn small" onClick={() => navigate(i.fix)}>Fix →</button>}
          {i.allowNA && i.state !== 'ok' && (i.state === 'na' ? <button className="btn small" onClick={() => act(() => s.final.setNotApplicable(i.key, null))}>Undo N/A</button> : <button className="btn small" onClick={() => setNa(i)}>N/A…</button>)}
        </div>
      ))}
      {na && <ReasonModal title={`Mark "${na.label}" as not applicable`} label="Reason (shown in the audit and package)" confirmLabel="Mark N/A" onCancel={() => setNa(null)} onConfirm={(r) => act(() => { s.final.setNotApplicable(na.key, r); setNa(null); })} />}
    </Card>
  );
}

// ------------------------------------------------------------------ narrative
function Narrative() {
  const s = useServices();
  const n = s.final.narrative;
  const sections = n.sections();
  const flags = n.review();
  const comp = n.completeness();
  const [key, setKey] = useState(sections[0].section_key);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const stale = n.stale();
  const aiOn = s.repo.aiSettings().enabled;
  const generate = async (useAI: boolean) => {
    setBusy(true);
    const r = await act(() => n.generate({ useAI }));
    if (r) useApp.getState().toast(`Drafted ${r.generated.length} section(s); kept ${r.skipped.length} you already edited.`, 'success');
    setBusy(false);
  };
  let lastChapter = '';
  return (
    <div className="grid" style={{ gridTemplateColumns: '280px 1fr', gap: 16 }}>
      <Card title="Sections" right={<Pill>{comp.done}/{comp.total}</Pill>}>
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="btn small primary" disabled={busy} onClick={() => generate(false)}><Wand2 size={13} /> {busy ? 'Drafting…' : 'Draft from records'}</button>
          {aiOn && <button className="btn small" disabled={busy} onClick={() => generate(true)}>With AI</button>}
        </div>
        {stale && <div className="tiny" style={{ color: '#b7791f', marginBottom: 6 }}>Records changed since the last draft.</div>}
        <div className="sectionlist">
          {SECTIONS.map((d) => {
            const sec = sections.find((x) => x.section_key === d.key)!;
            const head = d.chapter !== lastChapter ? (lastChapter = d.chapter, <div className="tiny" style={{ marginTop: 8, fontWeight: 700 }}>{d.chapter === 'prelim' ? 'PRELIMINARY PAGES' : CHAPTER_TITLES[d.chapter]}</div>) : null;
            return (
              <div key={d.key}>
                {head}
                <button className={`sectionitem ${key === d.key ? 'active' : ''}`} onClick={() => setKey(d.key)}>
                  <span>{d.title}</span>
                  <Pill tone={sec.status === 'approved' ? 'green' : sec.status === 'reviewed' ? 'blue' : sec.content.trim() ? '' : d.required ? 'red' : ''}>{sec.status === 'draft' ? (sec.content.trim() ? 'Draft' : d.kind === 'computed' ? 'Auto' : 'Empty') : sec.status}</Pill>
                </button>
              </div>
            );
          })}
        </div>
      </Card>
      <div className="stack">
        <SectionEditor key={key} sectionKey={key} flags={flags.filter((f) => f.key === key)} />
        <Card title="Narrative Report" right={<><button className="btn small" onClick={async () => setPdf((await act(async () => renderPdf(await n.build()))) ?? null)}><Eye size={13} /> Preview</button><button className="btn small primary" onClick={() => act(() => n.export(), 'Narrative Report exported to 08_Narrative_Report/Exports.')}><Download size={13} /> Export DOCX + PDF</button></>}>
          {comp.missing.length > 0 && <div className="tiny">Still needed: {comp.missing.slice(0, 6).map((m) => m.title).join(', ')}{comp.missing.length > 6 ? '…' : ''}</div>}
          {pdf && <div className="docviewer mt"><PdfPreview bytes={pdf} scale={1.0} /></div>}
        </Card>
      </div>
    </div>
  );
}

function SectionEditor({ sectionKey, flags }: { sectionKey: string; flags: Array<{ severity: string; message: string }> }) {
  const s = useServices();
  const n = s.final.narrative;
  const def = SECTIONS.find((d) => d.key === sectionKey)!;
  const sec = n.section(sectionKey);
  const [text, setText] = useState(sec.content);
  const dirty = text !== sec.content;
  const KIND: Record<string, string> = { generated: 'Drafted from your records', student: 'Your own writing', company: 'Company facts — from official sources only', computed: 'Computed automatically' };
  return (
    <Card title={def.title} right={<><Pill>{KIND[def.kind]}</Pill><Pill tone={sec.status === 'approved' ? 'green' : sec.status === 'reviewed' ? 'blue' : ''}>{sec.status}</Pill></>}>
      {def.kind === 'computed' ? (
        <Notice>This part is built automatically from your records (tables, figures, appendix index) when you preview or export.</Notice>
      ) : (
        <>
          {def.questions && def.questions.length > 0 && (
            <Notice>
              <b>Guiding questions</b> — answer in your own words:
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{def.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </Notice>
          )}
          {def.kind === 'company' && <Notice tone="amber">Use only facts from the company website, official materials, or your supervisor. Nothing here is invented.</Notice>}
          <textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} aria-label={def.title} placeholder={def.kind === 'student' ? 'Write this section yourself.' : ''} />
          <div className="tiny">{text.trim() ? text.trim().split(/\s+/).length : 0} words{/\[Describe/.test(text) ? ' · contains placeholders to replace' : ''}</div>
          {flags.map((f) => <Notice key={f.message} tone={f.severity === 'warning' ? 'amber' : ''}>{f.message}</Notice>)}
          <div className="row mt">
            <button className="btn primary" disabled={!dirty} onClick={() => act(() => n.save(sectionKey, text), 'Section saved.')}>Save</button>
            <button className="btn" disabled={dirty || !text.trim()} onClick={() => act(() => n.setStatus(sectionKey, 'reviewed'))}>Mark reviewed</button>
            <button className="btn" disabled={dirty || !text.trim() || /\[Describe/.test(text)} onClick={() => act(() => n.setStatus(sectionKey, 'approved'), 'Section approved.')}>Approve</button>
            {sec.status !== 'draft' && <button className="btn small" onClick={() => act(() => n.setStatus(sectionKey, 'draft'))}>Back to draft</button>}
          </div>
        </>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ portfolio
function Portfolio() {
  const s = useServices();
  const p = s.final.portfolio;
  const sel = p.selection();
  const selIds = new Set(sel.evidence.map((e) => e.id));
  const selEv = new Set(sel.events.map((e) => e.id));
  const all = s.repo.evidence().filter((e) => e.scope === 'task' || e.scope === 'certificate');
  const events = s.repo.workplaceEvents().filter((e) => e.review_status === 'confirmed');
  const issues = p.review();
  const reviewed = p.privacyReviewCurrent();
  const blockers = issues.filter((i) => i.severity === 'blocker');
  return (
    <div className="grid g21">
      <div className="stack">
        <Card title="Evidence" right={<Pill>{selIds.size} selected</Pill>}>
          {!all.length && <div className="tiny">No evidence yet.</div>}
          <div className="evidencegrid">
            {all.map((e) => (
              <label key={e.id} className="evidencecard" style={{ cursor: 'pointer', outline: selIds.has(e.id) ? '2px solid var(--green)' : undefined }}>
                <Thumb item={e} size={90} />
                <span className="small row"><input type="checkbox" checked={selIds.has(e.id)} disabled={e.confidentiality === 'confidential'} onChange={(ev) => act(() => p.select(e.id, ev.target.checked))} /> {e.title || e.original_name}</span>
                {e.confidentiality === 'confidential' && <span className="tiny">Confidential — cannot be included</span>}
              </label>
            ))}
          </div>
        </Card>
        <Card title="Workplace events" right={<Pill>{selEv.size} selected</Pill>}>
          {!events.length && <div className="tiny">No confirmed workplace events.</div>}
          {events.map((e) => (
            <label key={e.id} className="checkrow" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={selEv.has(e.id)} onChange={(ev) => act(() => p.selectEvent(e.id, ev.target.checked))} />
              <span className="checktext"><span className="checktitle">{e.title}</span><span className="checkdesc">{formatLong(e.event_date)} · {e.category}</span></span>
            </label>
          ))}
        </Card>
      </div>
      <div className="stack">
        <Card title="Privacy review" right={reviewed ? <Pill tone="green">Reviewed</Pill> : <Pill tone="amber">Needed</Pill>}>
          {!issues.length && <div className="tiny">No privacy issues found in the selection.</div>}
          {issues.map((i) => <Notice key={i.id + i.message} tone={i.severity === 'blocker' ? 'red' : 'amber'}><b>{i.title}</b>: {i.message}</Notice>)}
          <p className="tiny">Check every selected item for passwords, customer data, personal information, internal URLs, and private code before confirming.</p>
          <button className="btn" disabled={blockers.length > 0 || (!selIds.size && !selEv.size)} onClick={() => act(() => p.confirmPrivacyReview(), 'Privacy review recorded for this selection.')}>I reviewed the selection</button>
        </Card>
        <Card title="Export portfolio">
          <p className="small muted" style={{ marginTop: 0 }}>Creates the portfolio document (DOCX + PDF) and a Portfolio folder with copies of the selected files.</p>
          <button className="btn primary" disabled={!reviewed} onClick={() => act(async () => { const r = await p.export(); useApp.getState().toast(`Portfolio exported with ${r.copied} files.`, 'success'); })}><Download size={14} /> Export portfolio</button>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ completion
function Completion() {
  const s = useServices();
  const c = s.final.completion;
  const [up, setUp] = useState<{ kind: CompletionKind; name: string; bytes: Uint8Array } | null>(null);
  const [det, setDet] = useState({ receivedDate: new Date().toISOString().slice(0, 10), supervisorName: s.repo.placement()?.supervisor_name ?? '', companyName: s.repo.placement()?.company_name ?? '', notes: '' });
  return (
    <div className="grid g2">
      {c.list().map((d) => (
        <Card key={d.doc_kind} title={COMPLETION_LABEL[d.doc_kind]} right={<Pill tone={d.status === 'complete_signed' ? 'green' : d.file_id ? 'blue' : ''}>{COMPLETION_STATUS_LABEL[d.status]}</Pill>}>
          <p className="small muted" style={{ marginTop: 0 }}>{d.doc_kind === 'company_evaluation' ? 'Your supervisor fills in and signs the company evaluation. Upload the scan when you receive it.' : 'Issued by the company at the end of your training. Upload the scan you receive.'} The app never generates these.</p>
          {d.requested_at && <div className="tiny">Requested {d.requested_at}</div>}
          {d.received_date && <div className="tiny">Received {d.received_date}{d.supervisor_name ? ` · ${d.supervisor_name}` : ''}</div>}
          {d.rel_path && <button className="linkbtn" onClick={() => act(() => s.ws.open(d.rel_path!))}>{d.original_name}</button>}
          <div className="row mt">
            {!d.requested_at && <button className="btn small" onClick={() => act(() => c.markRequested(d.doc_kind), 'Marked as requested.')}>Mark requested</button>}
            <FileButton label="Upload scan" className="btn small" accept=".pdf,image/*" onFile={(name, bytes) => setUp({ kind: d.doc_kind, name, bytes })} />
            {d.file_id && <label className="small row"><input type="checkbox" checked={d.is_signed} onChange={(e) => act(() => c.confirmSigned(d.doc_kind, e.target.checked))} /> Signed copy confirmed</label>}
          </div>
        </Card>
      ))}
      {up && (
        <Modal title={`Upload ${COMPLETION_LABEL[up.kind]}`} onClose={() => setUp(null)} footer={<><button className="btn" onClick={() => setUp(null)}>Cancel</button><button className="btn primary" disabled={!det.receivedDate} onClick={() => act(async () => { await c.upload(up.kind, up.name, up.bytes, det); setUp(null); }, 'Stored in your workspace.')}>Store document</button></>}>
          <div className="small">{up.name}</div>
          <div className="formgrid">
            <Field label="Date received"><input type="date" value={det.receivedDate} onChange={(e) => setDet({ ...det, receivedDate: e.target.value })} /></Field>
            <Field label="Signed by"><input value={det.supervisorName} onChange={(e) => setDet({ ...det, supervisorName: e.target.value })} /></Field>
            <Field label="Company"><input value={det.companyName} onChange={(e) => setDet({ ...det, companyName: e.target.value })} /></Field>
            <Field label="Notes"><input value={det.notes} onChange={(e) => setDet({ ...det, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ package
function PackageTab({ ready }: { ready: boolean }) {
  const s = useServices();
  const pk = s.final.packages();
  const [busy, setBusy] = useState(false);
  const build = async (kind: 'draft' | 'final') => {
    setBusy(true);
    const r = await act(() => s.final.buildPackage(kind));
    if (r) useApp.getState().toast(`${kind === 'final' ? 'Final' : 'Draft'} package created with ${r.files} files: ${r.relPath}`, 'success');
    setBusy(false);
  };
  return (
    <div className="grid g2">
      <Card title="Build the submission package">
        <p className="small muted" style={{ marginTop: 0 }}>Collects the latest version of every document (Narrative Report, DTRs, weekly journals and reports, workplace reports, evidence index, portfolio, defense slides) into one ZIP with a manifest and the audit result.</p>
        {!ready && <Notice tone="amber">The final package is available once the audit has no missing items. You can build a clearly labelled DRAFT package any time.</Notice>}
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => build('draft')}><Package size={14} /> Draft package</button>
          <button className="btn primary" disabled={busy || !ready} onClick={() => build('final')}><Package size={14} /> Final package</button>
        </div>
      </Card>
      <Card title="Packages">
        {!pk.length && <div className="tiny">None yet.</div>}
        {pk.map((p) => {
          const f = s.repo.file(p.file_id);
          return (
            <div key={p.id} className="checkrow">
              <div className="checktext"><div className="checktitle">{p.kind === 'final' ? 'Final' : 'Draft'} package v{String(p.version).padStart(3, '0')}</div><div className="checkdesc">{new Date(p.created_at).toLocaleString()}</div></div>
              {f && <button className="btn small" onClick={() => act(() => s.ws.reveal(f.rel_path))}>Show</button>}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
