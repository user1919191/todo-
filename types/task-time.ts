export interface TaskTimeFields {
  workStartedAt?:string|null;workEndedAt?:string|null;estimatedMinutes?:number|null;
  timeSource?:'estimate'|'pomodoro';independentFocus?:boolean;
}
/** Display intervals preserve actual completion time; due dates alone are never an anchor. */
export function taskActivityInterval(task: TaskTimeFields & {startDate?:string|null;dueDate?:string|null;completedAt?:string|null;status?:string}) {
  const explicit = explicitTaskInterval(task) ?? explicitTaskInterval({workStartedAt:task.startDate,workEndedAt:task.dueDate});
  if (explicit) return {...explicit, estimated:false};
  if (task.status !== 'done' || !task.completedAt || !(task.estimatedMinutes && task.estimatedMinutes > 0)) return null;
  const end = Date.parse(task.completedAt);
  return Number.isFinite(end) ? {start:end-task.estimatedMinutes*60000,end,estimated:true} : null;
}
// Shared placement time for completed tasks; preserve the actual completion record.
export function taskTimelineTime(task:{workEndedAt?:string|null;dueDate?:string|null;completedAt?:string|null}):string|null{
  for(const value of [task.workEndedAt,task.dueDate,task.completedAt]){
    if(value&&Number.isFinite(Date.parse(value)))return value;
  }
  return null;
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
