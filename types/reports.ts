import type { StatisticsQuery, StatisticsResult } from './features';

export const REPORT_SECTIONS = ['overview','rhythm','hierarchy','flow','focus','distribution','agent','narrative','details','limits'] as const;
export const REPORT_SECTION_NAMES = ['本期概览','节奏','层级与流程','流量健康度','专注','分布','Agent 协作','叙述','明细','数据范围与限制'];
export const REPORT_TABLES = ['overdue','lateCompleted','stale','noDue','longestTasks','completed'] as const;
export const REPORT_TABLE_NAMES = ['逾期','已完成但逾期','停滞','无截止日期','最长任务','完成清单'];
export const reportTruncationLabel=(key:string)=>key.startsWith('notes:')?'备注':({completed:'完成清单',created:'新增清单',overdue:'逾期清单',lateCompleted:'已完成但逾期',stale:'停滞清单',noDue:'无截止日期',longestTasks:'最长任务',focusLongest:'专注章最长任务',narrativeCompleted:'叙述参考完成项',narrativeOverdue:'叙述参考逾期项',narrativeStale:'叙述参考停滞项',narrativePending:'叙述参考待办项',flowNodes:'流程节点'} as Record<string,string>)[key]??'明细';
export type ReportSection = typeof REPORT_SECTIONS[number];
export type ReportTable = typeof REPORT_TABLES[number];
export type ReportFormat = 'markdown'|'html'|'pdf';
export interface ReportProfile {
  format: ReportFormat; sections: ReportSection[]; tables: ReportTable[];
  includeNotes: boolean; detailLimit: number; staleDays: number;
  charts: 'both'|'tables'; remember: boolean;
  audience: 'self'|'team'|'manager'; tone: 'plain'|'concise'|'detailed';
}
export const DEFAULT_REPORT_PROFILE: ReportProfile = {
  format:'markdown',sections:[...REPORT_SECTIONS],tables:[...REPORT_TABLES],includeNotes:false,
  detailLimit:50,staleDays:14,charts:'both',remember:true,audience:'self',tone:'plain',
};
export interface ReportRequest { query: StatisticsQuery; profile: ReportProfile }
export interface ReportTask {
  id:string; title:string; listId:string; listName:string; groupId:string; groupName:string;
  priority:number; tags:string[]; workflowStage:string; status:string;
  createdAt:string; plannedDate:string|null; dueDate:string|null; completedAt:string|null; placementAt:string|null;
  taskSeconds:number; taskSecondsSource:'interval'|'estimate'|'none'; focusSecondsInPeriod:number;
  overdueDays:number|null; updatedAt?:string; notes?:string;
}
export interface ReportTableData { title:string; columns:string[]; rows:(string|number|null)[][]; numeric?:number[]; detail?:boolean }
export interface ReportChart { title:string; kind:'line'|'bar'|'horizontal'|'heatmap'|'donut'; labels:string[]; series:{name:string;values:(number|null)[];color:string}[] }
export interface ReportBlock { id:string; title:string; interpretation:string; tables:ReportTableData[]; charts:ReportChart[] }
export interface ReportNarrative {
  schemaVersion:1; headline:string; summary:string;
  achievements:{text:string;taskIds:string[]}[];
  projects:{listId:string;progress:string;taskIds:string[]}[];
  groups:{groupId:string;progress:string;taskIds:string[]}[];
  flowHealth:{text:string;basis:'recorded'|'suggestion'}[];
  risks:{text:string;taskIds:string[]}[];
  nextSteps:{text:string;taskIds:string[];basis:'recorded'|'suggestion'}[];
  limitations:string[];
}
export interface ReportFacts {
  schemaVersion:1; kind:'week'|'month'; query:StatisticsQuery; profile:ReportProfile;
  range:{from:string;to:string;timeZone:string;asOf:string}; scopeLabel:string;
  source:{calculationVersion:1;factsHash:string;coverageFrom:string;focusFrom:string;
    snapshot:{liveFrom:string;frozenDays:string[];savedAtRange:[string,string]|null};previousSnapshot:{frozenDays:string[];savedAtRange:[string,string]|null}};
  metrics:{created:number;completed:number;dueOpen:number;overdue:number;unfinished:number;netFlow:number;
    backlogStart:number|null;backlogEnd:number;backlogDelta:number|null;dailyAverageCreated:number;dailyAverageCompleted:number;
    rateCompletedOverOverdue:number|null;rateCompletedOverUnfinished:number|null;lateCompleted:number;staleOpen:number|null;
    noDueOpen:number|null;focusSeconds:number|null;taskSeconds:number;streakCurrent:number;streakLongest:number;peakDay:{day:string;value:number}|null};
  comparison:{previous:{from:string;to:string};deltas:{completed:number;created:number;overdue:number|null;dailyAverageCompleted:number;focusSeconds:number|null;ratePoints:number|null}};
  kpis:{label:string;value:string;delta:string;reason?:string}[];
  blocks:ReportBlock[];
  tasks:ReportTask[]; truncation:Record<string,{total:number;included:number}>; limitations:string[];
  allowedLists:{id:string;name:string}[];allowedGroups:{id:string;name:string}[];
  empty:boolean; upload:{fields:string[];tasks:number;characters:number};
}
export interface ReportVersion {
  id:string;reportId:string;version:number;createdAt:string;source:'model'|'template'|'edited';
  facts:ReportFacts;narrative:ReportNarrative;markdown:string;
  providerName:string|null;model:string|null;usage:{input:number;output:number;estimated:boolean;cost:number|null};
  stale?:boolean;staleReason?:string;deletedTaskIds?:string[];editedFromVersion?:number;
}
export interface ReportSummary { id:string;kind:string;from:string;to:string;updatedAt:string;latestVersion:number;scopeLabel:string }
export interface ReportPreview { facts:ReportFacts;token:string;model:{available:boolean;label:string;reason?:string;remainingTokens:number|null;remainingCost:number|null} }
export interface ReportProgress { jobId:string;stage:string;preview:string }
export interface ReportGeneration { version:ReportVersion|null;fallbackToken?:string;error?:string }
export interface ReportsAPI {
  preview(request:ReportRequest):Promise<ReportPreview>;
  generate(token:string,jobId:string,model:boolean,reportId?:string):Promise<ReportGeneration>;
  cancel(jobId:string):Promise<void>;
  list():Promise<ReportSummary[]>;
  get(id:string,version?:number):Promise<ReportVersion>;
  versions(id:string):Promise<{version:number;source:string;createdAt:string}[]>;
  edit(id:string,version:number,narrative:ReportNarrative):Promise<ReportVersion>;
  remove(id:string):Promise<void>;
  export(id:string,version:number,format:ReportFormat):Promise<string|null>;
  onProgress(callback:(progress:ReportProgress)=>void):()=>void;
}
