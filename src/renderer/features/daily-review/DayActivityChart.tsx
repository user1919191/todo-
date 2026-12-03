import type { DayActivity } from '../../../../types/features';

export function DayActivityChart({ activities, day, onOpen,prefix='昨日' }: { activities: DayActivity[]; day: string; onOpen: (id: string) => void;prefix?:'今日'|'昨日' }) {
  const start = new Date(day + 'T00:00:00').getTime();
  const next = new Date(day + 'T00:00:00'); next.setDate(next.getDate() + 1);
  const position=(value:string)=>{
    const date=new Date(value);
    if(date.getTime()<=start)return 0;
    if(date.getTime()>=next.getTime())return 100;
    return (date.getHours()+date.getMinutes()/60+date.getSeconds()/3600)/24*100;
  };
  const clock = (value: string) => new Date(value).toLocaleTimeString('zh-CN', {hour:'2-digit',minute:'2-digit',hour12:false});
  return <section className="day-activity" aria-label={prefix+'24小时活动分布'}>
    <div className="review-section-heading"><div><h3>{prefix} 24 小时</h3><p>任务按完成时间向前推算预计耗时；番茄钟按实际专注时段显示，暂停时间不计入。</p></div><div className="activity-legend"><span className="task">任务预计区间</span><span className="focus">番茄钟实际区间</span></div></div>
    <div className="activity-scroll"><div className="activity-chart">
      <div className="activity-axis"><span>活动</span><div>{Array.from({length:25},(_,hour)=><span key={hour} style={{left:`${hour/24*100}%`}}>{String(hour).padStart(2,'0')}:00</span>)}</div></div>
      {(['task','focus'] as const).map(kind => <div className="activity-group" key={kind}>
        <h4>{kind==='task'?'完成任务':'番茄钟'}</h4>
        {activities.filter(a=>a.kind===kind).map(a=>{
          const left=position(a.start);
          const width=Math.max(0,position(a.end)-left);
          const description=`${a.title}，${clock(a.start)}–${clock(a.end)}${a.estimated?'，预计耗时区间':kind==='task'?'，完成时刻':'，实际专注区间'}`;
          return <div className="activity-row" key={a.id}><span title={a.title}>{a.title}</span><div className="activity-track"><button disabled={!a.taskId} onClick={()=>a.taskId&&onOpen(a.taskId)} className={`activity-bar ${kind}${width===0?' is-marker':''}`} style={{left:`${left}%`,width:width===0?'4px':`${width}%`}} title={description} aria-label={description}><span>{clock(a.start)}–{clock(a.end)} {a.title}</span></button></div></div>;
        })}
        {!activities.some(a=>a.kind===kind)&&<p className="activity-empty">{kind==='task'?'没有已记录的完成任务':'没有已记录的专注时段'}</p>}
      </div>)}
    </div></div>
  </section>;
}
