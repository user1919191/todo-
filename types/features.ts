import type { Task } from './models';
export interface StatisticsQuery { mode: 'day' | 'week' | 'month'; date: string; timeZone: string; listId?: string; tagId?: string; priority?: number; }
export interface MetricTask { id: string; title: string; status: string; listId: string; listName: string; groupName: string; plannedDate: string | null; estimatedMinutes: number | null; completedAt: string | null; dueDate: string | null; workEndedAt?:string|null; currentStatus: string; taskSeconds:number;focusSeconds:number;totalSeconds:number; }
export interface DayActivity { id: string; taskId: string | null; title: string; kind: 'task' | 'focus'; start: string; end: string; estimated: boolean; }
export interface MetricBucket { key: string; label: string; count: number; taskIds: string[]; }
export interface TrendPoint { key: string; label: string; created: number | null; completed: number | null; overdue: number | null; }
export interface StatisticsResult {
 query: StatisticsQuery; from: string; to: string; asOf: string; version: number; coverageFrom: string; partial: boolean;
 created: number; completed: number; dueOpen: number | null; overdue: number | null; rate: number | null; focusSeconds: number | null;
 trends: TrendPoint[]; lists: MetricBucket[]; tags: MetricBucket[]; priorities: MetricBucket[];
 heatmap: { day: string; hour: number; count: number; taskIds: string[] }[];
 tasks: Record<'created' | 'completed' | 'dueOpen' | 'overdue', MetricTask[]>;
 daily: { unfinished: MetricTask[]; rate: number | null; activities: DayActivity[]; estimatedSeconds:number;pomodoroSeconds:number;totalSeconds:number };
 board:{estimatedSeconds:number;pomodoroSeconds:number;totalSeconds:number;completed:MetricTask[];unfinished:MetricTask[]};
}
export interface FlowResult { tasks: Task[]; externalIds: string[]; }
export interface ExportRequest { ids?: string[]; includeAttachments: boolean; }
export interface ExportPreview { token: string; tasks: number; addedPredecessors: number; attachments: number; bytes: number; }
export interface FocusCommand { action: 'start' | 'pause' | 'resume' | 'finish'; sessionId: string; taskId?: string | null; targetSeconds?: number; }
