/** Shared UI primitives in the mockup's visual language. */
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import * as pdfjs from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { X, Check, Upload } from 'lucide-react';
import type { ChecklistItem, ChecklistState } from '@/services/checklist/checklist';
import { CHECKLIST_STATE_LABEL, NON_OVERRIDABLE } from '@/services/checklist/checklist';
import { navigate } from '@/state/router';
import type { PickRequestDetail } from '@/platform/devbridge';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;

export function PageHead({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="pagehead">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="pagetitle">{title}</h1>
        {sub && <div className="pagesub">{sub}</div>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

export function Card({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="sectionrow">
          <div className="cardtitle">{title}</div>
          {right && <div className="row">{right}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Pill({ tone = '', children }: { tone?: string; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress">
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Notice({ tone = '', children }: { tone?: '' | 'amber' | 'green' | 'red'; children: ReactNode }) {
  return <div className={`notice ${tone}`}>{children}</div>;
}

export function Field({ label, hint, children, className = '' }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  const autoId = useId();
  // associate the label with a single form control so screen readers announce it
  const control = isValidElement<{ id?: string }>(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type) ? children : null;
  const id = control ? control.props.id ?? autoId : undefined;
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {control ? cloneElement(control, { id }) : children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<[T, ReactNode]>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabbar" role="tablist">
      {tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} className={`tab ${value === k ? 'active' : ''}`} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modalback" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modalhead">
          <h3>{title}</h3>
          <button className="btn small ghost" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
        {footer && <div className="row mt" style={{ justifyContent: 'flex-end' }}>{footer}</div>}
      </div>
    </div>
  );
}

export const STATE_TONE: Record<ChecklistState, string> = {
  completed: 'green', not_started: '', in_progress: 'blue', needs_review: 'amber', optional: '', not_applicable: '', awaiting_external: 'purple',
};

export function ChecklistRows({ items, onOverride }: { items: ChecklistItem[]; onOverride?: (item: ChecklistItem) => void }) {
  return (
    <div>
      {items.map((it) => {
        const done = it.state === 'completed';
        const na = it.state === 'not_applicable' || it.state === 'optional';
        return (
          <div className="checkrow" key={it.key}>
            <div className={`checkmark ${done ? 'done' : it.state === 'needs_review' ? 'review' : na ? 'na' : ''}`}>{done ? <Check size={13} /> : it.state === 'needs_review' ? '!' : na ? '–' : ''}</div>
            <div className="checktext">
              <div className="checktitle">
                {it.label} {!it.required && <span className="tiny">(optional)</span>}
              </div>
              {(it.detail || it.overridden) && (
                <div className="checkdesc">
                  {it.detail}
                  {it.overridden && <> · Marked manually: {it.overridden.reason}</>}
                </div>
              )}
            </div>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <Pill tone={STATE_TONE[it.state]}>{CHECKLIST_STATE_LABEL[it.state]}</Pill>
              {it.action && !done && (
                <button className="linkbtn" onClick={() => navigate(it.action!.route)}>
                  {it.action.label} →
                </button>
              )}
              {onOverride && !NON_OVERRIDABLE.has(it.key) && (
                <button className="btn small ghost" title="Manual override with a reason" onClick={() => onOverride(it)}>
                  ⋯
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Pick a local file and get its bytes (works in the desktop webview and the dev bridge). */
export function FileButton({ label = 'Choose file', accept, onFile, className = 'btn', multiple, disabled }: { label?: ReactNode; accept?: string; onFile: (name: string, bytes: Uint8Array) => void | Promise<void>; className?: string; multiple?: boolean; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          for (const f of files) await onFile(f.name, new Uint8Array(await f.arrayBuffer()));
          e.target.value = '';
        }}
      />
      <button type="button" className={className} disabled={disabled} onClick={() => ref.current?.click()}>
        <Upload size={14} /> {label}
      </button>
    </>
  );
}

/** Renders PDF bytes page by page (pdf.js) — the same file that is exported. */
export function PdfPreview({ bytes, scale = 1.25, maxPages = 30 }: { bytes: Uint8Array | null; scale?: number; maxPages?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const el = host.current;
    if (!el || !bytes) return;
    el.innerHTML = '';
    setErr(null);
    (async () => {
      try {
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
        for (let i = 1; i <= Math.min(doc.numPages, maxPages) && !cancelled; i++) {
          const page = await doc.getPage(i);
          const vp = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
          const canvas = document.createElement('canvas');
          canvas.width = vp.width;
          canvas.height = vp.height;
          canvas.style.width = `${vp.width / (window.devicePixelRatio || 1)}px`;
          el.appendChild(canvas);
          await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
        }
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bytes, scale, maxPages]);
  if (!bytes) return <div className="docviewer"><div className="empty">Preparing preview…</div></div>;
  return (
    <div className="docviewer" data-testid="pdf-preview">
      {err && <Notice tone="red">Preview failed: {err}</Notice>}
      <div ref={host} style={{ display: 'contents' }} />
    </div>
  );
}

/**
 * Dev-bridge folder/file picker: a plain browser cannot open a native dialog,
 * so the dev bridge asks for an absolute path. In the desktop app the native
 * dialog is used and this never appears.
 */
export function PathPromptHost() {
  const [req, setReq] = useState<PickRequestDetail | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    const h = (e: Event) => {
      setReq((e as CustomEvent<PickRequestDetail>).detail);
      setValue('');
    };
    window.addEventListener('ojt:pick-folder', h);
    return () => window.removeEventListener('ojt:pick-folder', h);
  }, []);
  if (!req) return null;
  const done = (v: string | null) => {
    req.resolve(v);
    setReq(null);
  };
  return (
    <Modal
      title={req.title}
      onClose={() => done(null)}
      footer={
        <>
          <button className="btn" onClick={() => done(null)}>Cancel</button>
          <button className="btn primary" disabled={!value.trim()} onClick={() => done(value.trim())}>Use this {req.file ? 'file' : 'folder'}</button>
        </>
      }
    >
      <Field label={`Absolute ${req.file ? 'file' : 'folder'} path`} hint="Development mode: type the full path. The desktop app shows the native folder dialog instead.">
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={req.file ? '/home/me/Backups/OJT_AutoGen_DB.sqlite' : '/home/me/Documents'} onKeyDown={(e) => e.key === 'Enter' && value.trim() && done(value.trim())} />
      </Field>
    </Modal>
  );
}

/** Small prompt for a required reason (overrides, Not Applicable, reopening). */
export function ReasonModal({ title, label, confirmLabel = 'Save', onCancel, onConfirm, children }: { title: string; label: string; confirmLabel?: string; onCancel: () => void; onConfirm: (reason: string) => void; children?: ReactNode }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={title} onClose={onCancel} footer={<><button className="btn" onClick={onCancel}>Cancel</button><button className="btn primary" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</button></>}>
      {children}
      <Field label={label}>
        <textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} style={{ minHeight: 70 }} />
      </Field>
    </Modal>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean } {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e) => live && setState({ data: null, error: (e as Error).message, loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
