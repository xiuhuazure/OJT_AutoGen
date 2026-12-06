/**
 * Final defense: slide outline drafted from confirmed records and the
 * Narrative Report, fully editable, exported as a PHINMA-themed PPTX with
 * speaker notes plus a handout PDF. Panel questions come with hints drawn from
 * the student's own records.
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Download, Wand2 } from 'lucide-react';
import { useServices, act, useApp } from '@/state/store';
import type { DefenseSlide } from '@/services/final/defense';
import { Card, Field, Notice, PageHead, Pill } from '@/components/ui';
import { Thumb } from './Evidence';

export function DefensePage() {
  const s = useServices();
  useApp((st) => st.rev);
  const d = s.final.defense;
  const slides = d.slides();
  const checks = d.check();
  const [sel, setSel] = useState<string | null>(slides[0]?.id ?? null);
  const [showQ, setShowQ] = useState(false);
  const cur = slides.find((x) => x.id === sel) ?? slides[0];
  return (
    <div>
      <PageHead eyebrow="After deployment" title="Final Defense" sub="Build your presentation from your confirmed records. Every slide is editable; nothing is final until you review it.">
        <button className="btn" onClick={() => act(() => d.generate({ replace: false }), slides.length ? 'Unreviewed slides refreshed from your records.' : 'Slide outline drafted.')}><Wand2 size={14} /> {slides.length ? 'Refresh unreviewed slides' : 'Draft slide outline'}</button>
        <button className="btn primary" disabled={!slides.length} onClick={() => act(() => d.export(), 'PPTX, handout PDF, and speaker notes exported to 11_Final_Defense.')}><Download size={14} /> Export PPTX</button>
      </PageHead>
      {!slides.length ? <div className="empty">Draft the slide outline to begin. It uses your Narrative Report sections and confirmed daily records.</div> : (
        <div className="grid" style={{ gridTemplateColumns: '260px 1fr 300px', gap: 16 }}>
          <Card title="Slides" right={<Pill>{slides.filter((x) => x.include).length}</Pill>}>
            {slides.map((x, i) => (
              <button key={x.id} className={`sectionitem ${cur?.id === x.id ? 'active' : ''}`} onClick={() => setSel(x.id)} style={{ opacity: x.include ? 1 : 0.5 }}>
                <span>{i + 1}. {x.title}</span>
                {x.reviewed ? <Pill tone="green">✓</Pill> : checks.some((c) => c.id === x.id) ? <Pill tone="amber">!</Pill> : null}
              </button>
            ))}
            <button className="btn small mt" onClick={() => act(() => d.addSlide('New slide', cur?.sort ?? slides.length))}><Plus size={13} /> Add slide</button>
          </Card>
          {cur && <SlideEditor key={cur.id} slide={cur} first={slides[0].id === cur.id} last={slides[slides.length - 1].id === cur.id} />}
          <div className="stack">
            <Card title="Checks" right={<Pill tone={checks.length ? 'amber' : 'green'}>{checks.length}</Pill>}>
              {!checks.length && <div className="tiny">All slides reviewed.</div>}
              {checks.slice(0, 10).map((c) => <div key={c.id + c.message} className="small" style={{ padding: '3px 0' }}><button className="linkbtn" onClick={() => setSel(c.id)}>{c.title}</button>: {c.message}</div>)}
            </Card>
            <Card title="Panel questions" right={<button className="linkbtn" onClick={() => setShowQ(!showQ)}>{showQ ? 'Hide' : 'Practice'}</button>}>
              {!showQ ? <div className="tiny">Likely questions with hints from your own records. Answer in your own words.</div> : d.panelQuestions().map((q) => (
                <details key={q.question} className="small" style={{ marginBottom: 8 }}>
                  <summary><b>{q.question}</b></summary>
                  <div className="tiny" style={{ marginTop: 4 }}>{q.answerHint}</div>
                  <div className="tiny muted">Source: {q.source}</div>
                </details>
              ))}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function SlideEditor({ slide, first, last }: { slide: DefenseSlide; first: boolean; last: boolean }) {
  const s = useServices();
  const d = s.final.defense;
  const [v, setV] = useState(slide);
  const dirty = JSON.stringify(v) !== JSON.stringify(slide);
  const evidence = s.repo.evidence().filter((e) => /^image\//.test(e.mime ?? '') && e.confidentiality !== 'confidential');
  const save = (patch: Partial<DefenseSlide> = {}) => act(() => d.save({ ...v, ...patch }), 'Slide saved.');
  return (
    <Card title={`Slide ${slide.sort + 1}`} right={<><button className="btn small" disabled={first} aria-label="Move up" onClick={() => act(() => d.move(slide.id, -1))}><ArrowUp size={13} /></button><button className="btn small" disabled={last} aria-label="Move down" onClick={() => act(() => d.move(slide.id, 1))}><ArrowDown size={13} /></button></>}>
      <div className="slidepreview">
        <div className="slidetitle">{v.title}</div>
        <ul>{v.bullets.filter(Boolean).map((b, i) => <li key={i}>{b}</li>)}</ul>
      </div>
      <Field label="Title"><input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
      <Field label="Bullets (one per line, up to 6)"><textarea rows={6} value={v.bullets.join('\n')} onChange={(e) => setV({ ...v, bullets: e.target.value.split('\n') })} /></Field>
      <Field label="Speaker notes"><textarea rows={4} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      {evidence.length > 0 && (
        <Field label="Images on this slide">
          <div className="evidencegrid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
            {evidence.map((e) => (
              <label key={e.id} className="evidencecard" style={{ cursor: 'pointer', outline: v.evidence_ids.includes(e.id) ? '2px solid var(--green)' : undefined }}>
                <Thumb item={e} size={60} />
                <span className="tiny row"><input type="checkbox" checked={v.evidence_ids.includes(e.id)} onChange={(ev) => setV({ ...v, evidence_ids: ev.target.checked ? [...v.evidence_ids, e.id] : v.evidence_ids.filter((x) => x !== e.id) })} />{(e.title || e.original_name || '').slice(0, 20)}</span>
              </label>
            ))}
          </div>
        </Field>
      )}
      {v.bullets.some((b) => b.includes('[')) && <Notice tone="amber">Replace the bracketed placeholders with your own content.</Notice>}
      <div className="row mt">
        <label className="small row"><input type="checkbox" checked={v.include} onChange={(e) => setV({ ...v, include: e.target.checked })} /> Include in presentation</label>
        <button className="btn primary" disabled={!dirty} onClick={() => save({ bullets: v.bullets.map((b) => b.trim()).filter(Boolean) })}>Save</button>
        <button className="btn" onClick={() => save({ bullets: v.bullets.map((b) => b.trim()).filter(Boolean), reviewed: !slide.reviewed })}>{slide.reviewed ? 'Mark unreviewed' : 'Save & mark reviewed'}</button>
      </div>
    </Card>
  );
}
