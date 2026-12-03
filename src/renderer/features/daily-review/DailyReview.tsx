import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useUIStore } from '../settings/uiStore';
import { useTaskStore } from '../tasks/store';
import { useLocalDay } from '../tasks/use-workspace-tasks';
import { DayMetrics } from './DayMetrics';
import { DayActivityChart } from './DayActivityChart';
import { PagedCollection } from '../tasks/components/PagedCollection';
import type { MetricTask, StatisticsResult } from '../../../../types/features';

export default function DailyReview({ onClose }: { onClose?: () => void }) {
  const today = useLocalDay();
  const [result, setResult] = useState<StatisticsResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [token, setToken] = useState('');
  useEffect(() => {
    let active=true;
    setLoading(true); setError('');
    const date=new Date(today+'T12:00:00'); date.setDate(date.getDate()-1);
    const day=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    window.electronAPI.features.statistics({mode:'day',date:day,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone})
      .then(data=>{if(active)setResult(data);}).catch(()=>{if(active)setError('昨日小结暂时无法生成，请重试。');}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  }, [today, reload]);
  useEffect(()=>{
    if(!result || token)return;
    const pending=sessionStorage.getItem('dolist-review-token'); if(!pending)return;
    sessionStorage.removeItem('dolist-review-token');setToken(pending);
    void window.electronAPI.features.reviewMark(pending,false).catch(()=>{});
  },[result,token]);
  const open=(id:string)=>{
    if(useTaskStore.getState().tasks.some(t=>t.id===id))useUIStore.getState().selectTask(id);
    else setError('该任务已归档或删除，历史记录仍保留在小结中。');
  };
  return <section className="feature-page daily-review-page">
    <header className="feature-heading"><div><h2>昨日小结</h2><p>{result?.from ?? '昨天'}，回看完成的事与投入的时间。</p></div><div className="review-header-actions"><button aria-label="重新生成" disabled={loading} onClick={()=>setReload(n=>n+1)}><RefreshCw size={17}/></button>{onClose&&<button aria-label="关闭" onClick={()=>{if(token)void window.electronAPI.features.reviewMark(token,true).catch(()=>{});onClose();}}><X size={18}/></button>}</div></header>
    {loading&&<p role="status">正在整理昨日记录…</p>}
    {error&&<p role="alert" className="inline-error">{error}</p>}
    {result&&<>
      <DayMetrics prefix="昨日" completed={result.completed} unfinished={result.daily.unfinished.length} focusSeconds={result.focusSeconds} partial={result.partial}/>
      {result.partial&&<p className="review-coverage">此日期的历史记录不完整，以下仅展示已有记录。</p>}
      <DayActivityChart day={result.from} activities={result.daily.activities} onOpen={open}/>
      <div className="review-task-groups"><ReviewTasks title="昨日完成的任务" items={result.tasks.completed} onOpen={open}/><ReviewTasks title="昨日未完成的任务" items={result.daily.unfinished} onOpen={open}/></div>
      <p className="review-coverage">未完成包含截至昨日结束仍未完成的计划或到期任务（含逾期），以及未安排日期的任务；已取消不计入。完成率 = 完成 ÷（完成 + 未完成）。</p>
    </>}
  </section>;
}
export function ReviewTasks({title,items,onOpen}:{title:string;items:MetricTask[];onOpen:(id:string)=>void}) {
  const sorted=[...items].sort((a,b)=>(b.completedAt??'').localeCompare(a.completedAt??'')||a.title.localeCompare(b.title));
  return <section className="review-task-section"><div className="review-section-heading"><h3>{title}</h3><span>{items.length} 项</span></div>
    <div className="review-task-columns"><span>任务 / 归属项目集</span><span>完成时间 / 日期</span></div>
    <PagedCollection label={title} items={sorted} renderItem={task=>{
      const date=task.plannedDate??(task.dueDate?new Date(task.dueDate).toLocaleDateString('sv-SE'):task.completedAt?new Date(task.completedAt).toLocaleDateString('sv-SE'):null);
      return <button className="review-task-row" onClick={()=>onOpen(task.id)}><span><strong>{task.title}</strong><small>{task.groupName} / {task.listName}</small></span><span><time>{task.completedAt?new Date(task.completedAt).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'尚未完成'}</time><small>{date?`${Number(date.slice(5,7))}月${Number(date.slice(8,10))}日`:'未安排日期'}</small></span></button>;
    }}/>
  </section>;
}
