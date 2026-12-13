/**
 * Files & backups: workspace health, generated documents (all versions kept),
 * stored originals, reconciliation, verified backups and previewed restores.
 */
import { useState } from 'react';
import { FolderOpen, RefreshCw, HardDriveDownload, Archive, Upload, ExternalLink } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import { navigate, setQuery, useRoute } from '@/state/router';
import type { ReconcileReport } from '@/services/filesystem/workspace';
import type { BackupPreview } from '@/services/backup/backup';
import { Card, Field, FileButton, Modal, Notice, PageHead, Pill, Tabs, useAsync } from '@/components/ui';

type Tab = 'documents' | 'originals' | 'backups';

const DOC_LABEL: Record<string, string> = {
  weekly_training_journal: 'Weekly Training Journal', weekly_digest: 'One-Page Weekly Summary', dtr_weekly: 'Weekly DTR', dtr_monthly: 'Monthly DTR', dtr_complete: 'Complete-Period DTR',
  weekly_accomplishment_report: 'Weekly Accomplishment Report', workplace_evidence_report: 'Workplace Evidence Report', evidence_index: 'Evidence Index', narrative_report: 'Narrative Report',
  portfolio: 'Practicum Portfolio', defense_presentation: 'Defense Presentation',
};

function size(n?: number) {
  if (!n) return '—';
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function FilesPage() {
  const s = useServices();
  const rev = useApp((st) => st.rev);
  const route = useRoute();
  const tab = (route.query.tab as Tab) || 'documents';
  const status = useAsync(() => s.ws.status(), [rev]);
  const [rec, setRec] = useState<ReconcileReport | null>(null);
  const st = status.data;
  return (
    <div>
      <PageHead eyebrow="Workspace" title="Files & Backups" sub={<>All files live in your workspace folder. Generated documents are versioned (<span className="kbd">_v001</span>, <span className="kbd">_v002</span>…) and never overwritten.</>}>
        <button className="btn" onClick={() => act(() => s.ws.openRoot())}><FolderOpen size={14} /> Open workspace</button>
        <button className="btn" onClick={async () => setRec((await act(() => s.ws.reconcile(), 'Workspace checked.')) ?? null)}><RefreshCw size={14} /> Check files</button>
      </PageHead>

      <div className="grid g4">
        <Card><div className="metriclabel">Workspace</div><div className="small path" style={{ wordBreak: 'break-all' }}>{st?.root ?? '—'}</div><div className="mt">{st ? <Pill tone={st.accessible && st.writable ? 'green' : 'red'}>{st.accessible ? (st.writable ? 'Accessible · writable' : 'Read-only') : 'Not accessible'}</Pill> : <Pill>Checking…</Pill>}</div></Card>
        <Card><div className="metriclabel">Last write</div><div className="metric" style={{ fontSize: 16 }}>{st?.lastWriteAt ? new Date(st.lastWriteAt).toLocaleString() : '—'}</div>{st?.lastWriteError && <div className="tiny" style={{ color: 'var(--red)' }}>{st.lastWriteError}</div>}</Card>
        <Card><div className="metriclabel">Last backup</div><div className="metric" style={{ fontSize: 16 }}>{st?.lastBackupAt ? new Date(st.lastBackupAt).toLocaleString() : 'Never'}</div></Card>
        <Card><div className="metriclabel">Stored files</div><div className="metric">{s.repo.allFiles().length}</div></Card>
      </div>
      {st?.error && <Notice tone="red">{st.error}</Notice>}
      {rec && (
        <Notice tone={rec.missing.length || rec.changed.length ? 'amber' : 'green'}>
          Checked {new Date(rec.checkedAt).toLocaleTimeString()}: {rec.ok} OK · {rec.missing.length} missing · {rec.changed.length} changed outside the app · {rec.orphaned.length} unrecognised · {rec.tempFilesRemoved} temporary files cleaned.
          {rec.missing.slice(0, 5).map((m) => <div key={m.id} className="tiny">Missing: {m.rel_path}</div>)}
          {rec.changed.slice(0, 5).map((m) => <div key={m.id} className="tiny">Changed: {m.rel_path}</div>)}
        </Notice>
      )}

      <div className="mt"><Tabs<Tab> tabs={[['documents', 'Generated documents'], ['originals', 'Uploaded originals'], ['backups', 'Backups & restore']]} value={tab} onChange={(t) => setQuery({ tab: t })} /></div>
      <div className="mt">{tab === 'documents' ? <Documents /> : tab === 'originals' ? <Originals /> : <Backups />}</div>
    </div>
  );
}

function Documents() {
  const s = useServices();
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('all');
  const [history, setHistory] = useState(false);
  const all = s.repo.documentVersions();
  const docs = all.filter((d) => (history || !all.some((other) => other.doc_type === d.doc_type && other.scope_key === d.scope_key && other.version > d.version)) && (format === 'all' || d.format === format) && `${DOC_LABEL[d.doc_type] ?? d.doc_type} ${d.scope_key}`.toLowerCase().includes(search.toLowerCase()));
  const download = async (path: string, share = false) => {
    const bytes = await s.ws.readFile(path);
    const name = path.split('/').pop() || 'document';
    const file = new File([new Uint8Array(bytes)], name, { type: path.endsWith('.pdf') ? 'application/pdf' : path.endsWith('.txt') ? 'text/plain' : 'application/octet-stream' });
    if (share && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); } catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) throw e; }
      return;
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (share) useApp.getState().toast('File downloaded. Attach it to your preferred app to share.', 'success');
  };
  if (!all.length) return <div className="empty">Your downloads will appear here. Export your weekly photo journal to get Word, PDF, TXT and HTML copies.</div>;
  return (
    <Card>
      <div className="export-guide"><h3>Edit here. Take your work anywhere.</h3><p>Use Word (DOCX) for Google Docs: download, upload to Google Drive, then open with Google Docs and use its Share button. PDF is ready to submit. TXT is plain text. HTML includes photos and opens in a browser.</p><p>To revise a journal here, choose Edit source below, then export again to keep a new version. Files and records are stored on this device; this site does not create public document links.</p></div>
      <div className="row mb"><input aria-label="Search documents" placeholder="Find a document…" value={search} onChange={(e) => setSearch(e.target.value)} /><select aria-label="File format" value={format} onChange={(e) => setFormat(e.target.value)}><option value="all">All formats</option>{['docx', 'pdf', 'txt', 'html', 'xlsx'].map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}</select><label className="small row"><input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> Show earlier versions</label></div>
      <table className="data">
        <thead><tr><th>Document</th><th>Scope</th><th>Version</th><th>Format</th><th>Status</th><th>Generated</th><th /></tr></thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td>{DOC_LABEL[d.doc_type] ?? d.doc_type}</td>
              <td className="tiny">{d.scope_key.replace('week:', 'Week ').replace('month:', '').replace('period:', '')}</td>
              <td>v{String(d.version).padStart(3, '0')}</td>
              <td>{d.format.toUpperCase()}</td>
              <td><Pill tone={d.status === 'current' ? 'green' : ''}>{d.status}</Pill></td>
              <td className="tiny">{new Date(d.generated_at).toLocaleString()}</td>
              <td className="row" style={{ flexWrap: 'nowrap' }}>
                {d.rel_path && <button className="btn small" onClick={() => act(() => s.ws.open(d.rel_path!))}><ExternalLink size={12} /> Open</button>}
                {d.rel_path && <button className="btn small" onClick={() => act(() => s.ws.reveal(d.rel_path!))}>Show</button>}
                {d.rel_path && <button className="btn small" onClick={() => act(() => download(d.rel_path!))}>Download</button>}
                {d.rel_path && <button className="btn small" onClick={() => act(() => download(d.rel_path!, true))}>Share file</button>}
                {d.doc_type === 'weekly_training_journal' && <button className="btn small" onClick={() => navigate(`/reports?week=${d.scope_key.replace('week:', '')}&tab=journal`)}>Edit source</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Originals() {
  const s = useServices();
  const files = s.repo.allFiles().filter((f) => f.origin === 'original');
  if (!files.length) return <div className="empty">No uploaded files yet.</div>;
  return (
    <Card>
      <table className="data">
        <thead><tr><th>File</th><th>Location</th><th>Size</th><th>SHA-256</th><th /></tr></thead>
        <tbody>
          {files.map((f) => (
            <tr key={f.id}>
              <td>{f.original_name}</td>
              <td className="tiny path">{f.rel_path}</td>
              <td>{size(f.size)}</td>
              <td className="tiny"><span className="kbd">{f.sha256.slice(0, 12)}</span></td>
              <td><button className="btn small" onClick={() => act(() => s.ws.open(f.rel_path))}>Open</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Backups() {
  const s = useServices();
  const platform = useApp((st) => st.platform)!;
  const hist = s.backup.history();
  const [restore, setRestore] = useState<{ bytes: Uint8Array; name: string; preview: BackupPreview & { kind: 'database' | 'workspace_zip'; fileCount?: number } } | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [target, setTarget] = useState<{ parent: string; name: string }>({ parent: '', name: 'OJT_AutoGen_Restored' });
  const [dry, setDry] = useState<{ root: string; conflicts: string[] } | null>(null);

  const doRestoreDb = () =>
    act(async () => {
      await s.backup.restoreDatabase(restore!.bytes, true);
      useApp.getState().toast('Database restored. Reopening…', 'success');
      setTimeout(() => window.location.reload(), 600);
    });

  return (
    <div className="grid g2">
      <div className="stack">
        <Card title="Create a backup">
          <p className="small muted" style={{ marginTop: 0 }}>A database backup is taken automatically every 24 hours and before any restore. Each backup is verified by reopening it.</p>
          <div className="row">
            <button className="btn primary" onClick={() => act(() => s.backup.backupDatabase('manual'), 'Verified database backup saved.')}><HardDriveDownload size={14} /> Back up database</button>
            <button className="btn" onClick={() => act(async () => { const r = await s.backup.backupWorkspaceZip(); return r; }, 'Full workspace ZIP saved.')}><Archive size={14} /> Full workspace ZIP</button>
          </div>
        </Card>
        <Card title="History">
          {!hist.length && <div className="tiny">No backups yet.</div>}
          <table className="data">
            <tbody>
              {hist.slice(0, 20).map((h) => (
                <tr key={h.id}>
                  <td className="tiny">{new Date(h.at).toLocaleString()}</td>
                  <td>{h.kind === 'database' ? 'Database' : 'Workspace ZIP'}</td>
                  <td className="tiny">{h.trigger}</td>
                  <td>{h.verified ? <Pill tone="green">Verified</Pill> : <Pill tone="amber">Unverified</Pill>}</td>
                  <td>{size(h.size)}</td>
                  <td><button className="btn small" onClick={() => act(() => s.ws.reveal(h.rel_path))}>Show</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <Card title="Restore">
        <p className="small muted" style={{ marginTop: 0 }}>Choose a database backup (<span className="kbd">.sqlite</span>) or a workspace ZIP. You will see what it contains before anything changes.</p>
        <FileButton label="Choose backup…" accept=".sqlite,.zip,.db" onFile={async (name, bytes) => { const preview = await s.backup.preview(bytes); setRestore({ bytes, name, preview }); setConfirmText(''); setDry(null); }} />
      </Card>

      {restore && (
        <Modal title={`Restore from ${restore.name}`} onClose={() => setRestore(null)} wide>
          {!restore.preview.ok ? <Notice tone="red">This file cannot be restored: {restore.preview.error ?? restore.preview.integrity}</Notice> : (
            <>
              <table className="data">
                <tbody>
                  <tr><td>Type</td><td>{restore.preview.kind === 'workspace_zip' ? `Workspace ZIP (${restore.preview.fileCount} files)` : 'Database backup'}</td></tr>
                  <tr><td>Student</td><td>{restore.preview.studentName ?? '—'}</td></tr>
                  <tr><td>Company</td><td>{restore.preview.company ?? '—'}</td></tr>
                  <tr><td>Integrity</td><td>{restore.preview.integrity}</td></tr>
                  <tr><td>Schema version</td><td>{restore.preview.schemaVersion}</td></tr>
                  {Object.entries(restore.preview.counts).map(([k, v]) => <tr key={k}><td className="tiny">{k.replace(/_/g, ' ')}</td><td>{v}</td></tr>)}
                </tbody>
              </table>
              {restore.preview.demo && <Notice tone="amber">This backup contains DEMO DATA.</Notice>}
              <div className="divider" />
              <h3>Replace the current database</h3>
              <Notice tone="amber">Your current database is backed up first, then replaced. The app reopens afterwards.</Notice>
              <Field label='Type "RESTORE" to confirm'><input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
              <button className="btn danger" disabled={confirmText !== 'RESTORE'} onClick={doRestoreDb}>Restore database</button>
              {restore.preview.kind === 'workspace_zip' && (
                <>
                  <div className="divider" />
                  <h3>Restore workspace files into a new folder</h3>
                  <p className="tiny">Files are extracted into a new folder. Existing files are never overwritten.</p>
                  <div className="formgrid">
                    <Field label="Location"><div className="row" style={{ flexWrap: 'nowrap' }}><input value={target.parent} onChange={(e) => setTarget({ ...target, parent: e.target.value })} /><button className="btn small" onClick={async () => { const p = await platform.dialog.pickFolder('Choose where to restore'); if (p) setTarget({ ...target, parent: p }); }}>Browse</button></div></Field>
                    <Field label="Folder name"><input value={target.name} onChange={(e) => setTarget({ ...target, name: e.target.value })} /></Field>
                  </div>
                  <div className="row">
                    <button className="btn" disabled={!target.parent} onClick={async () => setDry((await act(() => s.backup.restoreWorkspaceFiles(restore.bytes, target.parent, target.name, { dryRun: true }))) ?? null)}>Check first</button>
                    <button className="btn primary" disabled={!target.parent || !dry} onClick={() => act(async () => { const r = await s.backup.restoreWorkspaceFiles(restore.bytes, target.parent, target.name); useApp.getState().toast(`Restored ${r.restored} files to ${r.root}${r.conflicts.length ? ` (${r.conflicts.length} existing files kept)` : ''}.`, 'success'); })}>Restore files</button>
                  </div>
                  {dry && <Notice tone={dry.conflicts.length ? 'amber' : 'green'}>{dry.conflicts.length ? `${dry.conflicts.length} file(s) already exist in ${dry.root} and will be skipped.` : `No conflicts. Files will be restored to ${dry.root}.`}</Notice>}
                </>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
