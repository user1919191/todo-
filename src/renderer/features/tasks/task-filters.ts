import type { List, Task } from '../../../../types/models';
import { dateDay } from './task-selectors';

export type TimeField = 'plannedDate' | 'dueDate' | 'completedAt' | 'createdAt';
export interface OverviewFilter {
  groupId:string; listId:string; priority:string; status:string; search:string;
  timeField:TimeField; from:string; to:string;
}
export const emptyOverviewFilter:OverviewFilter = {groupId:'',listId:'',priority:'',status:'',search:'',timeField:'plannedDate',from:'',to:''};
export function matchesOverviewFilter(task:Task, filter:OverviewFilter, lists:List[]) {
  if (filter.groupId && !lists.some(list=>list.id===task.listId && (filter.groupId==='__ungrouped__' ? !list.groupId : list.groupId===filter.groupId))) return false;
  if (filter.listId && task.listId!==filter.listId) return false;
  if (filter.priority!=='' && task.priority!==Number(filter.priority)) return false;
  if (filter.status && (filter.status==='doing' ? task.status!=='todo'||task.workflowStage==='todo' : task.status!==filter.status)) return false;
  const query=filter.search.trim().toLocaleLowerCase();
  if (query && !(task.title+' '+(task.notes??'')).toLocaleLowerCase().includes(query)) return false;
  const day=dateDay(task[filter.timeField]);
  return !((filter.from||filter.to) && (!day || (filter.from && day<filter.from) || (filter.to && day>filter.to)));
}
export function flowPeriodRange(mode:'week'|'month'|'year', day:string) {
  const date=new Date(day+'T12:00:00');
  if(mode==='week')date.setDate(date.getDate()-(date.getDay()+6)%7);
  else if(mode==='month')date.setDate(1);
  else date.setMonth(0,1);
  const format=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const from=format(date);
  if(mode==='week')date.setDate(date.getDate()+7);
  else if(mode==='month')date.setMonth(date.getMonth()+1);
  else date.setFullYear(date.getFullYear()+1);
  date.setDate(date.getDate()-1);
  return {from,to:format(date)};
}
