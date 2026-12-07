export interface TaskTimeFields {
  workStartedAt?:string|null;workEndedAt?:string|null;estimatedMinutes?:number|null;
  timeSource?:'estimate'|'pomodoro';independentFocus?:boolean;
}
export function explicitTaskInterval(task:TaskTimeFields):{start:number;end:number}|null{
  if(!task.workStartedAt||!task.workEndedAt)return null;
  const start=Date.parse(task.workStartedAt),end=Date.parse(task.workEndedAt);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{start,end}:null;
}
export function taskDurationSeconds(task:TaskTimeFields):number{
  const interval=explicitTaskInterval(task);
  if(interval)return (interval.end-interval.start)/1000;
  // Snapshots from before independent accounting used estimates for focus time.
  if(task.independentFocus!==true&&task.timeSource==='pomodoro')return 0;
  return Math.max(0,task.estimatedMinutes??0)*60;
}
