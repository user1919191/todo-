import { useState } from 'react';
import type { DayActivity } from '../../../../types/features';

const LANE_HEIGHT=52;
export function DayActivityChart({ activities, day, onOpen,prefix='昨日' }: { activities: DayActivity[]; day: string; onOpen: (id: string) => void;prefix?:'今日'|'昨日' }) {
  const [kind,setKind]=useState<'task'|'focus'>('task');
  const visible=activities.filter(a=>a.kind===kind);
  const start=new Date(day+'T00:00:00').getTime(),next=new Date(day+'T00:00:00');next.setDate(next.getDate()+1);
  const position=(value:string)=>{
    const date=new Date(value);
    if(date.getTime()<=start)return 0;if(date.getTime()>=next.getTime())return 100;
    return (date.getHours()*60+date.getMinutes()+date.getSeconds()/60)/1440*100;
  };
  const clock=(value:string)=>Date.parse(value)===next.getTime()?'24:00':new Date(value).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
  const rows=new Map<string,{title:string;items:DayActivity[]}>();
  for(const activity of [...visible].sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id))){
    const key=activity.taskId??'free-focus',row=rows.get(key)??{title:activity.title,items:[]};
    row.items.push(activity);rows.set(key,row);
  }
  return <section className="day-activity" aria-label={prefix+'24小时活动分布'}>
    <div className="review-section-heading"><h3>{prefix}{kind==='task'?'任务时间分布':'番茄专注时间分布'}</h3><div className="activity-switch" role="group" aria-label="时间分布类型"><button type="button" aria-pressed={kind==='task'} onClick={()=>setKind('task')}>任务时间</button><button type="button" aria-pressed={kind==='focus'} onClick={()=>setKind('focus')}>番茄专注</button></div></div>
    <p className="activity-note">每格 10 分钟 · {kind==='task'?'优先使用任务起止时间，未设置时按完成时间 + 预计分钟展示。':'实际专注时段，暂停时间不计入。'}</p>
    <div className="activity-scroll"><div className="activity-chart">
      <div className="activity-axis"><span>任务 / 时段</span><div>{Array.from({length:145},(_,tick)=>{
        const time=String(Math.floor(tick/6)).padStart(2,'0')+':'+String(tick%6*10).padStart(2,'0');
        return <span key={tick} className={tick%6===0?'is-hour':'is-minute'} data-minute={tick*10} title={time} style={{left:tick/144*100+'%'}}>{tick%6===0?time:''}</span>;
      })}</div></div>
      <div className="activity-group" aria-label={kind==='task'?'任务时间轴':'番茄专注时间轴'}>
        {[...rows].map(([key,row])=><div className="activity-row" key={key}><span title={row.title}>{row.title}</span><div className="activity-track" style={{height:row.items.length*LANE_HEIGHT}}>
          {row.items.map((a,lane)=>{
            const left=position(a.start),width=Math.max(0,position(a.end)-left),range=clock(a.start)+'–'+clock(a.end);
            const description=range+' '+a.title+(a.estimated?'，预计耗时区间':a.kind==='focus'?'，实际专注区间':width===0?'，完成时刻':'，任务起止区间');
            return <div className="activity-lane" key={a.id} style={{top:lane*LANE_HEIGHT}}>
              <button type="button" className={'activity-label '+a.kind} onClick={()=>a.taskId&&onOpen(a.taskId)} aria-label={description} title={description} style={{left:'clamp(0px, '+left+'%, calc(100% - 280px))'}}><time>{range}</time><span>{a.title}</span></button>
              <button type="button" onClick={()=>a.taskId&&onOpen(a.taskId)} className={'activity-bar '+a.kind+(width===0?' is-marker':'')} style={{left:left+'%',width:width===0?'3px':width+'%'}} title={description} aria-label={description}><span className="sr-only">{range} {a.title}</span></button>
            </div>;
          })}
        </div></div>)}
        {!visible.length&&<div className="activity-empty" role="status">{kind==='task'?'没有可展示的任务时段':'没有番茄专注记录'}</div>}
      </div>
    </div></div>
  </section>;
}
