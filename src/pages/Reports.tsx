/**
 * Journal & Reports: weekly closing. One place to review the week's drafts
 * (journal reflection, one-page summary, accomplishment report), check the
 * DTR, preview the academic documents, export versioned DOCX/PDF/XLSX, and
 * track student / supervisor sign-off.
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Eye, FileCheck2, FolderOpen, RefreshCw, Upload } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { navigate, setQuery, useRoute } from '@/state/router';
import { appNow } from '@/services/app/context';
import { weekNumberFor } from '@/services/schedule/engine';
import { formatRange, formatShort, weekdayName } from '@/services/time/dates';
import { formatHours, formatTime12 } from '@/services/time/hours';
import { WEEKLY_DOC_LABEL, type WeeklyDocType } from '@/services/weekly/weekly';
import type { AccomplishmentContent, DigestContent, JournalReflection } from '@/services/narrative/weekly';
import type { ChecklistItem } from '@/services/checklist/checklist';
import { Card, ChecklistRows, Field, FileButton, Notice, PageHead, PdfPreview, Pill, ReasonModal, Tabs } from '@/components/ui';
import { safe } from '@/components/Shell';

type Tab = 'overview' | 'journal' | 'digest' | 'dtr' | 'accomplishment';
type DraftKey = 'reflection' | 'digest' | 'accomplishment';

export function Reports() {
  const s = useServices();
  useApp((st) => st.rev);
  const route = useRoute();
  const weeks = s.weekly.weekNumbers();
  const today = appNow(s.repo).date;
  const current = weekNumberFor(today, s.repo.placement()?.start_date) ?? 1;
  const week = Number(route.query.week) || Math.min(Math.max(1, current), weeks[weeks.length - 1] ?? 1);
  const tab = (route.query.tab as Tab) || 'overview';
  if (!weeks.length) return <div><PageHead eyebrow="Weekly closing" title="Journal & Reports" /><Notice>Set your OJT start date in Settings to begin weekly reporting.</Notice></div>;
  const data = safe(() => s.weekly.data(week));
  return (
    <div>
      <PageHead eyebrow="Weekly closing" title="Journal & Reports" sub={data ? <>Week {week} · {formatRange(data.start, data.end)} · {formatHours(data.totalHours)} h this week · {formatHours(data.cumulativeHours)} / {formatHours(data.requiredHours, 0)} h cumulative</> : `Week ${week}`}>
        <button className="btn small" aria-label="Previous week" disabled={week <= 1} onClick={() => setQuery({ week: String(week - 1) })}><ChevronLeft size={15} /></button>
        <select className="input" style={{ width: 120 }} value={week} onChange={(e) => setQuery({ week: e.target.value })}>
          {weeks.map((w) => <option key={w} value={w}>Week {w}</option>)}
        </select>
        <button className="btn small" aria-label="Next week" disabled={week >= weeks[weeks.length - 1]} onClick={() => setQuery({ week: String(week + 1) })}><ChevronRight size={15} /></button>
      </PageHead>
      {s.repo.documentFormat().bodyFont === 'Tahoma' && Object.keys(s.repo.documentFormat().tahomaFontIds ?? {}).length < 4 && <Notice>Word exports use Tahoma. PDF currently uses Helvetica until the Tahoma font files are added in Settings → Documents.</Notice>}
      <div className="export-guide"><p><b>Your weekly handoff:</b> review the journal and its photos, export, then send the PDF to your OJT adviser. Downloads & Backups keeps Word, PDF, TXT and HTML copies. Upload the Word copy to Google Docs for collaborative editing.</p></div>
      <Tabs<Tab>
        tabs={[['overview', 'Weekly journal'], ['journal', 'Edit journal'], ['dtr', 'DTR copies'], ['accomplishment', 'Final report'], ['digest', 'Optional summary']]}
        value={tab}
        onChange={(t) => setQuery({ tab: t })}
      />
      <div className="mt">
        {!data ? <Notice tone="amber">Week {week} has no scheduled or recorded days.</Notice>
          : tab === 'overview' ? <Overview key={week} week={week} />
          : tab === 'dtr' ? <DtrTab key={week} week={week} />
          : <DraftTab key={`${week}${tab}`} week={week} doc={tab} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ overview
function Overview({ week }: { week: number }) {
  const s = useServices();
  const data = s.weekly.data(week);
  const issues = s.weekly.issues(week);
  const check = s.checklist.weekly(week);
  const status = s.weekly.documentStatus(week);
  const period = s.repo.weeklyPeriod(week);
  const [busy, setBusy] = useState(false);
  const [override, setOverride] = useState<ChecklistItem | null>(null);
  const close = async () => {
    setBusy(true);
    const r = await act(() => s.weekly.closeWeek(week));
    if (r && !r.ok) useApp.getState().toast(`Week not closed: ${r.blocking[0]}`, 'error');
    else if (r?.ok) useApp.getState().toast(`Week ${week} photo journal exported (v${String(r.exported?.journal?.version ?? 1).padStart(3, '0')}).`, 'success');
    setBusy(false);
  };
  const signoffs: Array<[Parameters<typeof s.weekly.setSignoff>[1], string]> = [
    ['student_reviewed_at', 'I reviewed the weekly journal'],
    ['student_signed_at', 'I signed the weekly journal'],
    ['submitted_at', 'Weekly journal sent to OJT adviser'],
    ['supervisor_reviewed_at', 'Supervisor reviewed'],
    ['supervisor_signed_at', 'Supervisor signed'],
  ];
  return (
    <div className="grid g21">
      <div className="stack">
        <Card title="Days this week">
          <div className="minitimeline">
            {data.days.map((d) => (
              <button key={d.date} className="miniday" onClick={() => navigate(`/journal/daily?date=${d.date}`)}>
                <strong>{weekdayName(d.date).slice(0, 3)} {+d.date.slice(8)}</strong>
                <span>{d.isWork ? (d.confirmed ? `✓ ${formatHours(d.hours)} h` : 'Not confirmed') : d.statusLabel || d.nonWorkingReason || '—'}</span>
              </button>
            ))}
          </div>
        </Card>
        <Card title="Weekly readiness" right={<Pill tone={check.completed === check.total ? 'green' : ''}>{check.completed}/{check.total}</Pill>}>
          <ChecklistRows items={check.items} onOverride={setOverride} />
        </Card>
        <Card title="Documents" right={<button className="btn small" onClick={() => act(() => s.ws.open('04_Weekly_Training_Journals'))}><FolderOpen size={13} /> Open folder</button>}>
          <table className="data">
            <thead><tr><th>Document</th><th>Status</th><th>Files</th></tr></thead>
            <tbody>
              {(['journal'] as WeeklyDocType[]).map((k) => {
                const st = status[k];
                return (
                  <tr key={k}>
                    <td><button className="linkbtn" onClick={() => setQuery({ tab: k === 'journal' ? 'journal' : k })}>{WEEKLY_DOC_LABEL[k]}</button></td>
                    <td>{st.exported ? <Pill tone={st.stale ? 'amber' : 'green'}>{st.stale ? `v${String(st.version).padStart(3, '0')} · outdated` : `v${String(st.version).padStart(3, '0')}`}</Pill> : <Pill>Not exported</Pill>}</td>
                    <td>{st.files.map((f) => <button key={f.id} className="btn small" style={{ marginRight: 4 }} onClick={() => act(() => s.ws.open(f.rel_path))}>{f.format.toUpperCase()}</button>)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {status.journal.stale && <Notice tone="amber">Records changed after the last journal export. Export again to create a new version.</Notice>}
        </Card>
      </div>
      <div className="stack">
        <div className="bigcallout">
          <h3>Close Week {week}</h3>
          <p>Confirm daily entries, add captioned photos in Evidence, review the journal, then export its DOCX and PDF for the OJT adviser. This is the only weekly handoff.</p>
          {issues.blocking.length > 0 && <ul className="small" style={{ paddingLeft: 18 }}>{issues.blocking.map((b) => <li key={b}>{b}</li>)}</ul>}
          {issues.warnings.map((w) => <div key={w} className="tiny">⚠ {w}</div>)}
          <button className="btn primary mt" disabled={busy || issues.blocking.length > 0} onClick={close}><FileCheck2 size={14} /> {busy ? 'Exporting…' : 'Export weekly photo journal'}</button>
        </div>
        <Card title="Sign-off">
          {signoffs.map(([k, l]) => (
            <label key={k} className="checkrow" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={!!period?.[k]} onChange={(e) => act(() => s.weekly.setSignoff(week, k, e.target.checked))} />
              <span className="checktext"><span className="checktitle">{l}</span>{period?.[k] && <span className="checkdesc">{new Date(period[k]!).toLocaleString()}</span>}</span>
            </label>
          ))}
          <div className="tiny mt">Signatures are never generated. Mark these only after they actually happen.</div>
          <div className="row mt">
            <FileButton label="Attach signed scan" className="btn small" accept=".pdf,image/*" onFile={(n, b) => act(() => s.weekly.attachSigned(week, n, b), 'Signed copy stored.')} />
            {period?.signed_file_id && <Pill tone="green">Signed copy attached</Pill>}
          </div>
        </Card>
        <Card title="Later handoffs">
          <p className="small">Sir David, the owner, sends the official DTR at 100, 250, and 500 hours. Export your own reference copy from DTR copies. Compile the accomplishment report once, after the weekly journals are complete.</p>
          <div className="row"><button className="btn small" onClick={() => setQuery({ tab: 'dtr' })}>DTR copies</button><button className="btn small" onClick={() => setQuery({ tab: 'accomplishment' })}>Final report</button></div>
        </Card>
      </div>
      {override && (
        <ReasonModal title={`Mark "${override.label}" manually`} label="Reason" confirmLabel="Mark as not applicable" onCancel={() => setOverride(null)} onConfirm={(r) => act(() => { s.checklist.setOverride('weekly', String(week), override.key, 'not_applicable', r); setOverride(null); })}>
          {override.overridden && <button className="btn small" onClick={() => act(() => { s.checklist.clearOverride('weekly', String(week), override.key); setOverride(null); })}>Remove existing override</button>}
        </ReasonModal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ editors
type FieldSpec<T> = { key: keyof T; label: string; list?: boolean; rows?: number; hint?: string };

const REFLECTION_FIELDS: Array<FieldSpec<JournalReflection>> = [
  { key: 'summaryOfActivities', label: 'Summary of activities', rows: 6 },
  { key: 'technicalCompetencies', label: 'Technical competencies developed', rows: 4 },
  { key: 'professionalDevelopment', label: 'Professional development', rows: 4 },
  { key: 'challenges', label: 'Challenges and how they were addressed', rows: 4 },
  { key: 'plans', label: 'Plans for next week (one per line)', list: true, rows: 3 },
  { key: 'summary', label: 'Weekly summary', rows: 3 },
];
const DIGEST_FIELDS: Array<FieldSpec<DigestContent>> = [
  { key: 'narrative', label: 'Week narrative', rows: 6 },
  { key: 'accomplishments', label: 'Key accomplishments (one per line)', list: true, rows: 4 },
  { key: 'tools', label: 'Tools used (one per line)', list: true, rows: 3 },
  { key: 'competencies', label: 'Competencies (one per line)', list: true, rows: 3 },
  { key: 'challenge', label: 'Main challenge', rows: 2 },
  { key: 'learning', label: 'Key learning', rows: 2 },
  { key: 'nextFocus', label: 'Next week focus (one per line)', list: true, rows: 2 },
];
const ACC_FIELDS: Array<FieldSpec<AccomplishmentContent>> = [
  { key: 'objectives', label: 'Weekly objectives (one per line)', list: true, rows: 3, hint: 'Optional — only objectives you or your supervisor actually set.' },
  { key: 'major', label: 'Major accomplishments (one per line)', list: true, rows: 4 },
  { key: 'skills', label: 'Skills applied (one per line)', list: true, rows: 3 },
  { key: 'deliverables', label: 'Deliverables (one per line)', list: true, rows: 3 },
  { key: 'remarksNote', label: 'Remarks note', rows: 2 },
];

const DRAFT_OF: Record<Exclude<Tab, 'overview' | 'dtr'>, DraftKey> = { journal: 'reflection', digest: 'digest', accomplishment: 'accomplishment' };

function DraftTab({ week, doc }: { week: number; doc: Exclude<Tab, 'overview' | 'dtr'> }) {
  const s = useServices();
  const key = DRAFT_OF[doc];
  const drafts = s.weekly.drafts(week);
  const src = drafts.sources[key];
  const initial = drafts[key] as unknown as Record<string, unknown>;
  const [v, setV] = useState<Record<string, unknown>>(initial);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(false);
  const fields = (doc === 'journal' ? REFLECTION_FIELDS : doc === 'digest' ? DIGEST_FIELDS : ACC_FIELDS) as unknown as Array<FieldSpec<Record<string, unknown>>>;
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const printJournal = () => {
    const popup = window.open('', '_blank');
    if (!popup) { useApp.getState().toast('Allow the print window to open, then try again.', 'error'); return; }
    void act(async () => {
      if (dirty) s.weekly.saveDraft(week, key, v);
      const html = await s.weekly.journalHtml(week);
      popup.document.open(); popup.document.write(html); popup.document.close();
      await Promise.all(Array.from(popup.document.images).map((img) => img.complete ? Promise.resolve() : new Promise<void>((resolve) => { img.onload = () => resolve(); img.onerror = () => resolve(); })));
      await popup.document.fonts.ready;
      popup.focus(); popup.print();
    });
  };
  const preview = async () => {
    setLoading(true);
    if (dirty) s.weekly.saveDraft(week, key, v);
    const b = await act(() => s.weekly.preview(week, doc as WeeklyDocType));
    setPdf(b ?? null);
    setLoading(false);
  };
  const acc = doc === 'accomplishment' ? (v as unknown as AccomplishmentContent) : null;
  return (
    <div className="grid g2">
      <Card
        title={WEEKLY_DOC_LABEL[doc as WeeklyDocType]}
        right={<><Pill tone={src.source === 'edited' ? 'blue' : ''}>{src.source === 'edited' ? 'Your edits' : 'Generated draft'}</Pill>{src.review_state === 'reviewed' && <Pill tone="green">Reviewed</Pill>}{src.stale && <Pill tone="amber">Records changed</Pill>}</>}
      >
        {src.stale && <Notice tone="amber">Daily records changed after you edited this. Your edits are kept — regenerate to start again from the updated records.</Notice>}
        {doc === 'journal' && drafts.flags.map((f) => <Notice key={f} tone="amber">{f}</Notice>)}
        {doc === 'journal' && <div className="tiny" style={{ marginBottom: 6 }}>The daily entries are included as confirmed. This reflection is the weekly synthesis ({drafts.wordCount} words).</div>}
        {fields.map((f) => (
          <Field key={String(f.key)} label={f.label} hint={f.hint}>
            <textarea
              rows={f.rows ?? 3}
              value={f.list ? ((v[f.key as string] as string[]) ?? []).join('\n') : String(v[f.key as string] ?? '')}
              onChange={(e) => setV({ ...v, [f.key]: f.list ? e.target.value.split('\n') : e.target.value })}
              onBlur={() => f.list && setV((cur) => ({ ...cur, [f.key]: ((cur[f.key as string] as string[]) ?? []).map((x) => x.trim()).filter(Boolean) }))}
            />
          </Field>
        ))}
        {acc && (
          <>
            <Notice>This week's facts feed the one-time accomplishment report. Complete all weekly journals first, then compile the report here.</Notice>
            <button className="btn primary" onClick={() => act(() => s.weekly.exportFinalAccomplishment(), 'Complete accomplishment report exported.')}>Export complete accomplishment report</button>
            <Field label="Remarks">
              <select value={acc.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })}>
                {['Completed', 'Ongoing', 'For Revision', 'Pending'].map((r) => <option key={r}>{r}</option>)}
              </select>
            </Field>
            <div className="small"><b>Task table</b> <span className="tiny">(from confirmed daily facts — edit them in the daily journal)</span></div>
            <table className="data">
              <thead><tr><th>Date</th><th>Task</th><th>Output</th><th>Hours</th></tr></thead>
              <tbody>{acc.rows.map((r) => <tr key={r.sourceActivityId + r.task}><td>{formatShort(r.date)}</td><td>{r.task}</td><td>{r.output}</td><td>{r.hours == null ? '' : formatHours(r.hours)}</td></tr>)}</tbody>
            </table>
            {acc.problems.length > 0 && <div className="tiny mt">Problems and solutions: {acc.problems.length} from your daily facts.</div>}
          </>
        )}
        <div className="row mt">
          <button className="btn primary" disabled={!dirty} onClick={() => act(() => s.weekly.saveDraft(week, key, v), 'Draft saved.')}>Save edits</button>
          <button className="btn" onClick={() => act(() => { if (dirty) s.weekly.saveDraft(week, key, v); s.weekly.markReviewed(week, key); }, 'Marked as reviewed.')}>Mark reviewed</button>
          <button className="btn small" onClick={() => act(() => { const d = s.weekly.drafts(week, { regenerate: [key] }); setV(d[key] as unknown as Record<string, unknown>); }, 'Regenerated from your confirmed records.')}><RefreshCw size={13} /> Regenerate</button>
        </div>
      </Card>
      <Card title="Document preview" right={<><button className="btn small" disabled={loading} onClick={preview}><Eye size={13} /> {loading ? 'Rendering…' : pdf ? 'Refresh' : 'Preview'}</button>{doc === 'journal' && <button className="btn small" onClick={printJournal}>Print / Save PDF with local fonts</button>}{doc !== 'accomplishment' && <button className="btn small primary" onClick={() => act(async () => { if (dirty) s.weekly.saveDraft(week, key, v); return s.weekly.exportWeek(week, [doc as WeeklyDocType]); }, 'Exported as DOCX and PDF.')}><Download size={13} /> Export</button>}</>}>
        {pdf ? <div className="docviewer"><PdfPreview bytes={pdf} scale={1.1} /></div> : <div className="empty">A4 · 1-inch margins · Times New Roman 12 · justified · 1.5 spacing. Select Preview to render the document.</div>}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ DTR
function DtrTab({ week }: { week: number }) {
  const s = useServices();
  const data = s.weekly.data(week);
  const p = s.weekly.dtrPeriodForWeek(data);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  return (
    <div className="stack">
      <Card title="Owner-submitted DTR milestones">
        <p className="small">Sir David sends the official DTR. These exports are your own transparent reference copies, built from confirmed attendance through the day each milestone is reached.</p>
        <div className="row">{([100, 250, 500] as const).map((hours) => <button key={hours} className="btn small" onClick={() => act(() => s.weekly.exportMilestoneDtr(hours), `${hours}-hour student copy exported.`)}><Download size={13} /> {hours} hours</button>)}</div>
      </Card>
      <Card title={`Attendance detail — Week ${week}`} right={<button className="btn small" onClick={async () => setPdf((await act(() => s.weekly.preview(week, 'dtr'))) ?? null)}><Eye size={13} /> Preview PDF</button>}>
        <table className="data">
          <thead><tr><th>Date</th><th>Day</th><th>Time In</th><th>Time Out</th><th>Break</th><th>Hours Rendered</th><th>Tasks / Key Activities</th><th>Supervisor Initials</th></tr></thead>
          <tbody>
            {p.rows.map((r) => (
              <tr key={r.date} style={r.provisional ? { color: 'var(--muted)' } : undefined}>
                <td><button className="linkbtn" onClick={() => navigate(`/journal/daily?date=${r.date}`)}>{formatShort(r.date)}</button></td>
                <td>{r.day}</td><td>{r.timeIn}</td><td>{r.timeOut}</td><td>{r.breakText}</td>
                <td>{r.provisional ? <Pill tone="amber">Unconfirmed</Pill> : formatHours(r.hours)}</td><td>{r.tasks}</td><td>{r.initials}</td>
              </tr>
            ))}
            <tr><td colSpan={5}><b>Weekly Total Hours</b></td><td><b>{formatHours(p.totalHours)}</b></td><td colSpan={2} /></tr>
            <tr><td colSpan={5}><b>Cumulative Hours</b></td><td><b>{formatHours(p.cumulativeHours)}</b></td><td colSpan={2}>of {formatHours(p.requiredHours, 0)} required</td></tr>
          </tbody>
        </table>
        <div className="tiny mt">Hours are computed from time in/out minus unpaid breaks. Unconfirmed days do not count. Blocked dates appear as zero-hour rows. Supervisor initials are written by hand on the printed copy.</div>
        {data.days.filter((d) => d.isWork && d.timeIn).length === 0 && <Notice>No work days recorded yet for this week.</Notice>}
      </Card>
      {pdf && <Card title="Preview"><div className="docviewer"><PdfPreview bytes={pdf} scale={1.0} /></div></Card>}
      <div className="tiny">Schedule reference: {data.days.filter((d) => d.timeIn).map((d) => `${weekdayName(d.date).slice(0, 3)} ${formatTime12(d.timeIn!)}–${formatTime12(d.timeOut!)}`).join(' · ')}</div>
    </div>
  );
}
