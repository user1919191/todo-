import { useEffect, useState } from 'react';
import { useUIStore } from '../settings/uiStore';
import { useTaskStore } from '../tasks/store';
import { useLocalDay } from '../tasks/use-workspace-tasks';
import type { MetricBucket, StatisticsResult } from '../../../../types/features';

type Metric = keyof StatisticsResult['tasks'];
export default function DailyReview({ onClose }: { onClose?: () => void }) {
  const today = useLocalDay();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [result, setResult] = useState<StatisticsResult | null>(null);
  const [token, setToken] = useState('');
  const [metric, setMetric] = useState<Metric | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try {
      const date = new Date(today + 'T12:00:00');
      date.setDate(date.getDate() - 1);
      const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      setResult(await window.electronAPI.features.statistics({ mode: 'day', date: day, timeZone: zone }));
    } catch { setError('昨日小结暂时无法生成。'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [today]);
  useEffect(() => {
    if (!result || token) return;
    const pending = sessionStorage.getItem('dolist-review-token');
    if (!pending) return;
    sessionStorage.removeItem('dolist-review-token'); setToken(pending);
    void window.electronAPI.features.reviewMark(pending, false);
  }, [result, token]);
  const close = () => { if (token) void window.electronAPI.features.reviewMark(token, true); onClose?.(); };
  const open = (id: string) => {
    if (useTaskStore.getState().tasks.some(task => task.id === id)) useUIStore.getState().selectTask(id);
    else setNotice('该任务已归档或删除，暂时无法打开详情。');
  };
  if (loading) return <div role="status" className="feature-page">正在整理昨日记录…</div>;
  return <section className="feature-page">
    <header className="feature-heading"><div><h2>昨日小结</h2>{result && <p>{result.from} · {zone}{result.partial ? ' · 历史记录部分可用' : ''}</p>}</div><div><button title="重新生成" aria-label="重新生成" onClick={() => void load()}>↻</button>{onClose && <button title="关闭" aria-label="关闭" onClick={close}>×</button>}</div></header>
    {error && <p role="alert">{error}<button onClick={() => void load()}>重试</button></p>}
    {result && <>
      <div className="metric-grid">
        {([['昨日新增', result.created, 'created'], ['昨日完成', result.completed, 'completed'], ['昨日到期未完成', result.dueOpen, 'dueOpen'], ['昨日逾期', result.overdue, 'overdue']] as const).map(([label, value, key]) => <button className="metric-cell" key={key} onClick={() => { setMetric(key); setSelectedIds(null); }}><span>{label}</span><strong>{value === null ? '未记录' : value}</strong></button>)}
        <div className="metric-cell"><span>昨日专注</span><strong>{result.focusSeconds === null ? '未记录' : Math.round(result.focusSeconds / 60) + ' 分钟'}</strong></div>
      </div>
      <p className="review-summary">{result.completed ? `昨天完成了 ${result.completed} 件任务。` : '昨天没有已记录的完成任务。'}{result.dueOpen ? `还有 ${result.dueOpen} 件昨日到期的任务需要安排。` : ''}</p>
      <Distribution label="清单完成分布" items={result.lists} onPick={ids => { setMetric('completed'); setSelectedIds(ids); }} />
      <Distribution label="标签完成分布" items={result.tags} onPick={ids => { setMetric('completed'); setSelectedIds(ids); }} />
      {metric && <section className="distribution"><h3>{({ created: '昨日新增', completed: '昨日完成', dueOpen: '昨日到期未完成', overdue: '昨日逾期' })[metric]}</h3>{result.tasks[metric].filter(item => !selectedIds || selectedIds.includes(item.id)).length ? result.tasks[metric].filter(item => !selectedIds || selectedIds.includes(item.id)).map(item => <button key={item.id} onClick={() => open(item.id)}>{item.title}{metric === 'completed' && item.completedAt ? ' · 完成于 ' + new Date(item.completedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''} · 当前状态：{item.currentStatus}</button>) : <p>{result.partial ? '该日期的历史记录尚不完整' : '没有对应任务'}</p>}</section>}
      {notice && <p role="status">{notice}</p>}
    </>}
  </section>;
}
function Distribution({ label, items, onPick }: { label: string; items: MetricBucket[]; onPick: (ids: string[]) => void }) {
  return <section className="distribution"><h3>{label}</h3>{items.length ? items.map(item => <button key={item.key} onClick={() => onPick(item.taskIds)}><span>{item.label}</span><strong>{item.count}</strong></button>) : <p>暂无已完成的记录</p>}</section>;
}