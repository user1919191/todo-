import { CheckCircle2, CircleDashed, Clock3, PieChart } from 'lucide-react';

export function DayMetrics({ prefix, completed, unfinished, focusSeconds, partial = false }: {
  prefix: '今日' | '昨日'; completed: number; unfinished: number; focusSeconds: number | null; partial?: boolean;
}) {
  const total = completed + unfinished;
  const minutes = focusSeconds === null ? null : Math.floor(focusSeconds / 60);
  const items = [
    {label: prefix + '完成', value: completed, unit: '项', icon: CheckCircle2},
    {label: prefix + '未完成', value: unfinished, unit: '项', icon: CircleDashed},
    {label: prefix + '完成率', value: total ? Math.round(completed / total * 1000) / 10 : '—', unit: total ? '%' : '', icon: PieChart},
    {label: prefix + '专注时间', value: minutes === null ? '未记录' : minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60}` : minutes, unit: minutes === null ? '' : '分钟', icon: Clock3},
  ];
  return <div className="day-metrics" aria-label={prefix + '统计'}>{items.map(item => <div className="day-metric" key={item.label}>
    <div><span>{item.label}</span><item.icon size={17} aria-hidden="true" /></div>
    <p><strong>{item.value}</strong><span>{item.unit}</span></p>
    {partial && <small>已有记录</small>}
  </div>)}</div>;
}
