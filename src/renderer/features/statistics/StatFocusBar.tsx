import { X } from 'lucide-react';

export interface FocusChip {
  key: string;
  label: string;
  onRemove: () => void;
}

interface StatFocusBarProps {
  chips: FocusChip[];
  count: number;
  note: string | null;
  onClear: () => void;
}

export default function StatFocusBar({ chips, count, note, onClear }: StatFocusBarProps) {
  const summary = chips.length ? `焦点：${chips.map((chip) => chip.label).join('，')}，明细 ${count} 条` : '焦点：未选择';
  return (
    <div className="stat-focusbar" aria-live="polite">
      <span className="stat-sr-only">{summary}</span>
      <span className="stat-focusbar-label">焦点</span>
      {chips.length ? (
        <>
          {chips.map((chip) => (
            <span className="stat-chip" key={chip.key}>
              {chip.label}
              <button type="button" aria-label={`移除焦点维度：${chip.label}`} onClick={chip.onRemove}>
                <X size={10} />
              </button>
            </span>
          ))}
          <button type="button" className="stat-focusbar-clear" onClick={onClear}>
            × 清除焦点
          </button>
        </>
      ) : (
        <span>未选择 · 点击 KPI、图表或分布开始下钻</span>
      )}
      {note && <span className="stat-card-hint">{note}</span>}
      <span className="stat-focusbar-count">{chips.length ? `明细 ${count} 条 · 见下方明细表` : ''}</span>
    </div>
  );
}
