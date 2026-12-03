import { CheckCircle2, CircleDashed, Clock3, PieChart } from 'lucide-react';
import { useState } from 'react';

export function DayMetrics({ prefix, completed, unfinished, focusSeconds, partial = false,breakdown }: {
  prefix: '今日' | '昨日'; completed: number; unfinished: number; focusSeconds: number | null; partial?: boolean;
  breakdown?:{estimatedSeconds:number;pomodoroSeconds:number};
}) {
  const [kind,setKind]=useState<'total'|'estimate'|'pomodoro'>('total');
  const total = completed + unfinished;
  const selectedSeconds=breakdown?(kind==='total'?breakdown.estimatedSeconds+breakdown.pomodoroSeconds:kind==='estimate'?breakdown.estimatedSeconds:breakdown.pomodoroSeconds):focusSeconds;
  const minutes = selectedSeconds === null ? null : Math.floor(selectedSeconds / 60);
  const items = [
    {label: prefix + '完成', value: completed, unit: '项', icon: CheckCircle2},
    {label: prefix + '未完成', value: unfinished, unit: '项', icon: CircleDashed},
    {label: prefix + '完成率', value: total ? Math.round(completed / total * 1000) / 10 : '—', unit: total ? '%' : '', icon: PieChart},
    {label: prefix + '专注时间', value: minutes === null ? '未记录' : minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60}` : minutes, unit: minutes === null ? '' : '分钟', icon: Clock3},
  ];
  return <div className="day-metrics" aria-label={prefix + '统计'}>{items.map(item => <div className="day-metric" key={item.label}>
    <div><span>{item.label}</span><item.icon size={17} aria-hidden="true" /></div>
    <p><strong>{item.value}</strong><span>{item.unit}</span></p>
    {breakdown&&item.label===prefix+'专注时间'&&<label className="focus-breakdown-control"><span className="sr-only">专注时间统计口径</span><select aria-label="专注时间统计口径" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="total">预估 + 番茄钟</option><option value="estimate">总预估时间</option><option value="pomodoro">总番茄钟时间</option></select></label>}
    {partial && <small>已有记录</small>}
  </div>)}</div>;
}
