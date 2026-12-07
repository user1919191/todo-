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
  const rows=new Map<string,{title:string;items:{activity:DayActivity;lane:number}[];ends:number[]}>();
  for(const activity of [...activities].sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id))){
    const key=activity.taskId??'free-focus';
    const row=rows.get(key)??{title:activity.title,items:[],ends:[]};
    const left=position(activity.start),right=Math.max(left+0.5,position(activity.end));
    let lane=row.ends.findIndex(end=>end<=left);
    if(lane<0)lane=row.ends.length;
    row.ends[lane]=right;row.items.push({activity,lane});rows.set(key,row);
  }
  return <section className="day-activity" aria-label={prefix+'24小时活动分布'}>
    <div className="review-section-heading"><div><h3>{prefix} 24 小时</h3></div><div className="activity-legend"><span className="task">任务区间 / 预计区间</span><span className="focus">番茄钟实际区间</span></div></div>
    <div className="activity-scroll"><div className="activity-chart">
      <div className="activity-axis"><span>活动</span><div>{Array.from({length:25},(_,hour)=><span key={hour} style={{left:`${hour/24*100}%`}}>{String(hour).padStart(2,'0')}:00</span>)}</div></div>
      <div className="activity-group" aria-label="任务与番茄钟共用时间轴">
        {[...rows].map(([key,row])=><div className="activity-row" key={key}><span title={row.title}>{row.title}</span><div className="activity-track" style={{height:Math.max(1,row.ends.length)*36}}>
        {row.items.map(({activity:a,lane})=>{
          const left=position(a.start);
          const width=Math.max(0,position(a.end)-left);
          const description=`${a.title}，${clock(a.start)}–${clock(a.end)}${a.estimated?'，预计耗时区间':a.kind==='task'?(width===0?'，完成时刻':'，自定义任务区间'):'，番茄钟实际专注区间'}`;
          return <button key={a.id} disabled={!a.taskId} onClick={()=>a.taskId&&onOpen(a.taskId)} className={`activity-bar ${a.kind}${width===0?' is-marker':''}`} style={{left:`${left}%`,width:width===0?'4px':`${width}%`,top:lane*36+3}} title={description} aria-label={description}><span>{clock(a.start)}–{clock(a.end)} {a.title}</span></button>;
        })}</div></div>)}
        {!activities.length&&<p className="activity-empty">没有已记录的任务或专注时段</p>}
      </div>
    </div></div>
  </section>;
}
