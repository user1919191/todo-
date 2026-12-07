import { CheckCircle2, CircleDashed, Clock3, PieChart } from 'lucide-react';
import { useState, type ReactNode } from 'react';

export function DayMetrics({ prefix, completed, unfinished, focusSeconds, partial = false, breakdown,
  variant = 'cards', notes, extra }: {
  prefix: '今日' | '昨日'; completed: number; unfinished: number; focusSeconds: number | null; partial?: boolean;
  breakdown?: { estimatedSeconds: number; pomodoroSeconds: number };
  variant?: 'cards' | 'compact';
  notes?: Partial<Record<'completed' | 'unfinished' | 'rate' | 'focus', string>>;
  extra?: ReactNode;
}) {
  const [kind, setKind] = useState<'total' | 'estimate' | 'pomodoro'>('total');
  const total = completed + unfinished;
  const rate = total ? Math.round(completed / total * 1000) / 10 : 0;
  const selectedSeconds = breakdown ? (kind === 'total' ? breakdown.estimatedSeconds + breakdown.pomodoroSeconds
    : kind === 'estimate' ? breakdown.estimatedSeconds : breakdown.pomodoroSeconds) : focusSeconds;
  const minutes = selectedSeconds === null ? null : Math.floor(selectedSeconds / 60);
  const focusValue = minutes === null ? '未记录' : minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60}` : minutes;
  const focusUnit = minutes === null ? '' : '分钟';
  const selector = breakdown && <label className="focus-breakdown-control"><span className="sr-only">专注时间统计口径</span>
    <select aria-label="专注时间统计口径" value={kind} onChange={event => setKind(event.target.value as typeof kind)}>
      <option value="total">任务 + 番茄钟</option><option value="estimate">总任务时间</option><option value="pomodoro">总番茄钟时间</option>
    </select></label>;
  if (variant === 'compact') return <div className="overview-band is-compact" aria-label={prefix + '统计'}>
    <div className="overview-progress"><div><span>{prefix}进度</span><strong>{total ? rate + '%' : '—'}</strong></div>
      <div className={'progress-track' + (total > 0 && completed === total ? ' is-complete' : '')} role="progressbar" aria-label={prefix + '任务完成进度'} aria-valuenow={rate} aria-valuemin={0} aria-valuemax={100}>
        <i className="progress-fill" style={{ width: rate + '%' }} />
      </div>
    </div>
    <span className="overview-completed">已完成 <strong>{completed} / {total}</strong></span>
    {extra}
    <div className="metric-inline"><span>专注</span><strong>{focusValue}<small>{focusUnit}</small></strong></div>
    {selector}
  </div>;
  const items = [
    { key: 'completed', label: prefix + '完成', value: completed, unit: '项', icon: CheckCircle2 },
    { key: 'unfinished', label: prefix + '未完成', value: unfinished, unit: '项', icon: CircleDashed },
    { key: 'rate', label: prefix + '完成率', value: total ? rate : '—', unit: total ? '%' : '', icon: PieChart },
    { key: 'focus', label: prefix + '专注时间', value: focusValue, unit: focusUnit, icon: Clock3 },
  ] as const;
  return <div className="day-metrics overview-band is-cards" aria-label={prefix + '统计'}>{items.map(item => <div className="day-metric" key={item.key}>
    <div><span>{item.label}</span><item.icon size={17} aria-hidden="true" /></div>
    <p><strong>{item.value}</strong><span>{item.unit}</span></p>
    {item.key === 'focus' && selector}
    {notes?.[item.key] && <small className="metric-note">{notes[item.key]}</small>}
    {partial && <small className="metric-partial">已有记录</small>}
  </div>)}</div>;
}
