import { useEffect, useRef } from 'react';
import { richHtml } from '@/services/documents/richText';

export function RichNarrative({ value, onChange, disabled, label }: { value: string; onChange: (text: string) => void; disabled: boolean; label: string }) {
  const editor = useRef<HTMLDivElement>(null);
  const selection = useRef<Range | null>(null);
  const emitted = useRef<string | null>(null);
  useEffect(() => {
    if (editor.current && value !== emitted.current) editor.current.innerHTML = richHtml(value);
  }, [value]);
  const remember = () => {
    const s = window.getSelection();
    if (s?.rangeCount && editor.current?.contains(s.anchorNode)) selection.current = s.getRangeAt(0).cloneRange();
  };
  const emit = () => {
    const read = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
      if (!(node instanceof HTMLElement)) return '';
      if (['SCRIPT', 'STYLE', 'IMG'].includes(node.tagName)) return '';
      if (node.tagName === 'BR') return '\n';
      let text = Array.from(node.childNodes).map(read).join('');
      if (['B', 'STRONG'].includes(node.tagName) || node.style.fontWeight === 'bold') text = `**${text}**`;
      if (['I', 'EM'].includes(node.tagName) || node.style.fontStyle === 'italic') text = `__${text}__`;
      const sizeMap: Record<string, number> = { '1': 8, '2': 10, '3': 12, '4': 14, '5': 18, '6': 24, '7': 32 };
      const points = node.tagName === 'FONT' ? sizeMap[node.getAttribute('size') ?? ''] : parseFloat(node.style.fontSize);
      if (points >= 8 && points <= 40) text = `[size=${Math.round(points)}]${text}[/size]`;
      if (['P', 'DIV'].includes(node.tagName) && node !== editor.current) text += '\n\n';
      return text;
    };
    const text = editor.current ? read(editor.current).trim() : '';
    emitted.current = text;
    onChange(text);
  };
  const command = (name: string, argument?: string) => {
    editor.current?.focus();
    if (selection.current) { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(selection.current); }
    document.execCommand(name, false, argument);
    remember(); emit();
  };
  return <div className="rich-narrative">
    <div className="row mb" role="toolbar" aria-label={`${label} formatting`}>
      <button type="button" className="btn small" disabled={disabled} aria-label="Bold selection" onMouseDown={(e) => e.preventDefault()} onClick={() => command('bold')}><b>B</b></button>
      <button type="button" className="btn small" disabled={disabled} aria-label="Italic selection" onMouseDown={(e) => e.preventDefault()} onClick={() => command('italic')}><i>I</i></button>
      <select aria-label={`${label} font size`} disabled={disabled} defaultValue="3" onChange={(e) => command('fontSize', e.target.value)} style={{ width: 120 }}>{[[8, 1], [10, 2], [12, 3], [14, 4], [18, 5], [24, 6], [32, 7]].map(([pt, size]) => <option key={pt} value={size}>{pt} pt</option>)}</select><span className="tiny">Tahoma · select words to format</span>
    </div>
    <div ref={editor} contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-label={label} aria-multiline="true" aria-readonly={disabled} className="rich-editor" onInput={emit} onMouseUp={remember} onKeyUp={remember} onBlur={remember} onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); emit(); }} />
  </div>;
}
